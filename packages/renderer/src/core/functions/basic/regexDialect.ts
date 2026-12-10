/**
 * The A2UI 1.0 regex dialect of the basic catalog `regex` function (`catalog.json`
 * `regex.args.pattern`, `functions.yaml#test_evaluate_function_regex_v10_*`).
 *
 * A portable subset of ECMAScript patterns in Unicode mode with no flags: matching is
 * case-sensitive, `.` excludes line terminators, `\d`, `\w` and `\b` are ASCII, and `^`/`$` match
 * only at the ends of the value (JS without the `m` flag already behaves so, so the pattern is
 * compiled as is). Rejected: backreferences, lookbehind, named groups, inline flags, `\p{…}`,
 * patterns over 256 code points and the shapes that may backtrack catastrophically: a nested
 * quantifier, overlapping alternation inside a repeated group, and adjacent overlapping unbounded
 * quantifiers (directly or across nullable atoms). DOM-free and React-free.
 */
import { FunctionError } from "../registry"

/** Longest pattern the dialect accepts, in code points. */
export const MAX_PATTERN_CODE_POINTS = 256

/** Longest value `regex` tests; a longer value is invalid. */
export const MAX_VALUE_CODE_POINTS = 4096

/** Rule codes carried in the FunctionError message. */
export type RegexRuleCode =
  | "UNSUPPORTED_SYNTAX"
  | "NESTED_QUANTIFIER"
  | "OVERLAPPING_ALTERNATION"
  | "ADJACENT_OVERLAP"
  | "PATTERN_TOO_LONG"

/** Inclusive code point ranges, sorted and merged. */
type Ranges = readonly (readonly [number, number])[]

type Node =
  | { readonly kind: "set"; readonly set: Ranges }
  | { readonly kind: "assert" }
  | { readonly kind: "group"; readonly alts: readonly Node[][]; readonly lookahead: boolean }
  | { readonly kind: "quant"; readonly node: Node; readonly min: number; readonly max: number }

const MAX_CODE_POINT = 0x10ffff

const fail = (code: RegexRuleCode, detail: string): never => {
  throw new FunctionError({ functionName: "regex", message: `regex: ${code}: ${detail}` })
}

function normalize(ranges: readonly (readonly [number, number])[]): Ranges {
  const sorted = [...ranges].sort((a, b) => a[0] - b[0])
  const out: [number, number][] = []
  for (const [lo, hi] of sorted) {
    const last = out.at(-1)
    if (last !== undefined && lo <= last[1] + 1) last[1] = Math.max(last[1], hi)
    else out.push([lo, hi])
  }
  return out
}

function complement(ranges: Ranges): Ranges {
  const out: [number, number][] = []
  let next = 0
  for (const [lo, hi] of ranges) {
    if (lo > next) out.push([next, lo - 1])
    next = hi + 1
  }
  if (next <= MAX_CODE_POINT) out.push([next, MAX_CODE_POINT])
  return out
}

function intersects(a: Ranges, b: Ranges): boolean {
  return a.some(([alo, ahi]) => b.some(([blo, bhi]) => alo <= bhi && blo <= ahi))
}

const cp = (char: string): number => char.codePointAt(0) ?? 0
const single = (code: number): Ranges => [[code, code]]

const DIGIT: Ranges = [[48, 57]]
const WORD: Ranges = normalize([
  [48, 57],
  [65, 90],
  [95, 95],
  [97, 122],
])
const SPACE: Ranges = normalize(
  [9, 10, 11, 12, 13, 32, 0xa0, 0x1680, 0x2028, 0x2029, 0x202f, 0x205f, 0x3000, 0xfeff]
    .map((c): [number, number] => [c, c])
    .concat([[0x2000, 0x200a]])
)
const LINE_TERMINATORS: Ranges = normalize([
  [10, 10],
  [13, 13],
  [0x2028, 0x2029],
])
const DOT: Ranges = complement(LINE_TERMINATORS)

const CLASS_ESCAPES: { readonly [key: string]: Ranges } = {
  d: DIGIT,
  D: complement(DIGIT),
  w: WORD,
  W: complement(WORD),
  s: SPACE,
  S: complement(SPACE),
}

const CONTROL_ESCAPES: { readonly [key: string]: number } = {
  t: 9,
  n: 10,
  v: 11,
  f: 12,
  r: 13,
  "0": 0,
}

/** Recursive-descent parser over the code points of a pattern. */
class Parser {
  readonly #chars: readonly string[]
  #pos = 0

  constructor(pattern: string) {
    this.#chars = Array.from(pattern)
  }

  parse(): Node[][] {
    const alts = this.#alternatives()
    if (this.#pos < this.#chars.length) fail("UNSUPPORTED_SYNTAX", "unbalanced ')'")
    return alts
  }

  #peek(offset = 0): string | undefined {
    return this.#chars[this.#pos + offset]
  }

  #next(): string {
    const char = this.#chars[this.#pos++]
    if (char === undefined) return fail("UNSUPPORTED_SYNTAX", "unexpected end of pattern")
    return char
  }

  #alternatives(): Node[][] {
    const alts: Node[][] = [this.#sequence()]
    while (this.#peek() === "|") {
      this.#pos++
      alts.push(this.#sequence())
    }
    return alts
  }

  #sequence(): Node[] {
    const items: Node[] = []
    for (let char = this.#peek(); char !== undefined && char !== "|" && char !== ")"; ) {
      items.push(this.#quantified(this.#atom()))
      char = this.#peek()
    }
    return items
  }

  #quantified(node: Node): Node {
    const char = this.#peek()
    let bounds: [number, number] | undefined
    if (char === "*") bounds = [0, Number.POSITIVE_INFINITY]
    else if (char === "+") bounds = [1, Number.POSITIVE_INFINITY]
    else if (char === "?") bounds = [0, 1]
    else if (char === "{") bounds = this.#braces()
    if (bounds === undefined) return node
    if (char !== "{") this.#pos++
    if (node.kind === "assert") fail("UNSUPPORTED_SYNTAX", "quantified assertion")
    if (this.#peek() === "?") this.#pos++
    return { kind: "quant", node, min: bounds[0], max: bounds[1] }
  }

  /** `{n}`, `{n,}` or `{n,m}` at the cursor; undefined (and no move) otherwise. */
  #braces(): [number, number] | undefined {
    const rest = this.#chars.slice(this.#pos).join("")
    const match = /^\{(\d+)(,(\d*))?\}/.exec(rest)
    if (match === null) return fail("UNSUPPORTED_SYNTAX", "lone '{'")
    this.#pos += Array.from(match[0]).length
    const min = Number(match[1])
    const max =
      match[2] === undefined ? min : match[3] === "" ? Number.POSITIVE_INFINITY : Number(match[3])
    if (max < min) fail("UNSUPPORTED_SYNTAX", "quantifier range out of order")
    return [min, max]
  }

  #atom(): Node {
    const char = this.#next()
    switch (char) {
      case "^":
      case "$":
        return { kind: "assert" }
      case ".":
        return { kind: "set", set: DOT }
      case "[":
        return { kind: "set", set: this.#class() }
      case "(":
        return this.#group()
      case "\\":
        return this.#escape()
      case "*":
      case "+":
      case "?":
      case "{":
      case "}":
      case "]":
        return fail("UNSUPPORTED_SYNTAX", `unexpected '${char}'`)
      default:
        return { kind: "set", set: single(cp(char)) }
    }
  }

  #group(): Node {
    let lookahead = false
    if (this.#peek() === "?") {
      this.#pos++
      const kind = this.#next()
      if (kind === "=" || kind === "!") lookahead = true
      else if (kind === "<") {
        const after = this.#peek()
        fail("UNSUPPORTED_SYNTAX", after === "=" || after === "!" ? "lookbehind" : "named group")
      } else if (kind !== ":") fail("UNSUPPORTED_SYNTAX", "inline flags")
    }
    const alts = this.#alternatives()
    if (this.#next() !== ")") fail("UNSUPPORTED_SYNTAX", "unclosed group")
    return lookahead ? { kind: "assert" } : { kind: "group", alts, lookahead }
  }

  /** An escape outside a class. */
  #escape(): Node {
    const char = this.#peek()
    if (char === "b" || char === "B") {
      this.#pos++
      return { kind: "assert" }
    }
    if (char !== undefined && /[1-9]/.test(char)) fail("UNSUPPORTED_SYNTAX", "backreference")
    if (char === "k") fail("UNSUPPORTED_SYNTAX", "backreference")
    return { kind: "set", set: this.#escapeSet() }
  }

  /** The set of one escape (`\` consumed), shared by atoms and classes. */
  #escapeSet(): Ranges {
    const char = this.#next()
    const known = CLASS_ESCAPES[char]
    if (known !== undefined) return known
    if (char === "p" || char === "P") return fail("UNSUPPORTED_SYNTAX", "unicode property")
    const control = CONTROL_ESCAPES[char]
    if (control !== undefined) {
      if (char === "0" && /\d/.test(this.#peek() ?? "")) fail("UNSUPPORTED_SYNTAX", "octal")
      return single(control)
    }
    if (char === "c") {
      const letter = this.#next()
      if (!/[A-Za-z]/.test(letter)) fail("UNSUPPORTED_SYNTAX", "bad \\c escape")
      return single(cp(letter) % 32)
    }
    if (char === "x") return single(this.#hex(2))
    if (char === "u") {
      if (this.#peek() === "{") {
        this.#pos++
        let digits = ""
        while (this.#peek() !== "}") digits += this.#next()
        this.#pos++
        const code = Number.parseInt(digits, 16)
        if (!/^[0-9A-Fa-f]+$/.test(digits) || code > MAX_CODE_POINT) {
          fail("UNSUPPORTED_SYNTAX", "bad \\u{…} escape")
        }
        return single(code)
      }
      return single(this.#hex(4))
    }
    // Unicode mode allows only syntax characters and `/` as identity escapes.
    if (!/[\^$\\.*+?()[\]{}|/-]/.test(char)) fail("UNSUPPORTED_SYNTAX", `escape '\\${char}'`)
    return single(cp(char))
  }

  #hex(count: number): number {
    let digits = ""
    for (let i = 0; i < count; i++) digits += this.#next()
    if (!/^[0-9A-Fa-f]+$/.test(digits)) fail("UNSUPPORTED_SYNTAX", "bad hex escape")
    return Number.parseInt(digits, 16)
  }

  /** A character class (`[` consumed). */
  #class(): Ranges {
    const negated = this.#peek() === "^"
    if (negated) this.#pos++
    const ranges: (readonly [number, number])[] = []
    while (this.#peek() !== "]") {
      const lo = this.#classAtom()
      if (this.#peek() === "-" && this.#peek(1) !== "]" && this.#peek(1) !== undefined) {
        this.#pos++
        const hi = this.#classAtom()
        const [loRange] = lo
        const [hiRange] = hi
        if (lo.length !== 1 || hi.length !== 1 || loRange === undefined || hiRange === undefined) {
          return fail("UNSUPPORTED_SYNTAX", "class escape in a range")
        }
        if (loRange[0] !== loRange[1] || hiRange[0] !== hiRange[1] || hiRange[0] < loRange[0]) {
          return fail("UNSUPPORTED_SYNTAX", "bad class range")
        }
        ranges.push([loRange[0], hiRange[0]])
      } else {
        ranges.push(...lo)
      }
    }
    this.#pos++
    const set = normalize(ranges)
    return negated ? complement(set) : set
  }

  #classAtom(): Ranges {
    const char = this.#next()
    if (char !== "\\") return single(cp(char))
    if (this.#peek() === "b") {
      this.#pos++
      return single(8)
    }
    if (this.#peek() === "-") {
      this.#pos++
      return single(cp("-"))
    }
    return this.#escapeSet()
  }
}

/** True when the node can match the empty string. */
function nullable(node: Node): boolean {
  switch (node.kind) {
    case "assert":
      return true
    case "set":
      return false
    case "quant":
      return node.min === 0 || nullable(node.node)
    case "group":
      return node.alts.some((alt) => alt.every(nullable))
  }
}

/** The characters a match of `items` may start with. */
function firstSet(items: readonly Node[]): Ranges {
  const out: (readonly [number, number])[] = []
  for (const item of items) {
    out.push(...firstOf(item))
    if (!nullable(item)) break
  }
  return normalize(out)
}

function firstOf(node: Node): Ranges {
  switch (node.kind) {
    case "assert":
      return []
    case "set":
      return node.set
    case "quant":
      return firstOf(node.node)
    case "group":
      return normalize(node.alts.flatMap((alt) => firstSet(alt)))
  }
}

/** True when the node holds a quantifier with a variable count. */
function hasVariableQuantifier(node: Node): boolean {
  switch (node.kind) {
    case "quant":
      return node.max !== node.min || hasVariableQuantifier(node.node)
    case "group":
      return node.alts.some((alt) => alt.some(hasVariableQuantifier))
    default:
      return false
  }
}

const isPrefix = (a: readonly Node[], b: readonly Node[]): boolean =>
  a.length < b.length && JSON.stringify(a) === JSON.stringify(b.slice(0, a.length))

function checkQuantifier(node: Extract<Node, { kind: "quant" }>): void {
  if (node.max <= 1) return
  if (hasVariableQuantifier(node.node))
    fail("NESTED_QUANTIFIER", "a repeated group holds a quantifier")
  if (node.node.kind !== "group") return
  const alts = node.node.alts
  for (let i = 0; i < alts.length; i++) {
    for (let j = i + 1; j < alts.length; j++) {
      const a = alts[i] ?? []
      const b = alts[j] ?? []
      if (isPrefix(a, b) || isPrefix(b, a) || intersects(firstSet(a), firstSet(b))) {
        fail("OVERLAPPING_ALTERNATION", "alternatives of a repeated group overlap")
      }
    }
  }
}

/** An unbounded atom followed, across nullable atoms, by an unbounded atom of overlapping set. */
function checkSequence(items: readonly Node[]): void {
  items.forEach((item, index) => {
    if (item.kind !== "quant" || item.max !== Number.POSITIVE_INFINITY) return
    const own = firstOf(item.node)
    for (const next of items.slice(index + 1)) {
      if (
        next.kind === "quant" &&
        next.max === Number.POSITIVE_INFINITY &&
        intersects(own, firstOf(next.node))
      ) {
        fail("ADJACENT_OVERLAP", "adjacent unbounded quantifiers overlap")
      }
      if (!nullable(next)) break
    }
  })
}

function walk(alts: readonly Node[][]): void {
  for (const items of alts) {
    checkSequence(items)
    for (const item of items) visit(item)
  }
}

function visit(node: Node): void {
  if (node.kind === "quant") {
    checkQuantifier(node)
    visit(node.node)
  } else if (node.kind === "group") {
    walk(node.alts)
  }
}

const checked = new Set<string>()
const compiled = new Map<string, RegExp>()
const CACHE_LIMIT = 256

/**
 * Checks `pattern` against the A2UI 1.0 regex dialect.
 *
 * @throws {FunctionError} whose message names the rule (UNSUPPORTED_SYNTAX, NESTED_QUANTIFIER,
 *   OVERLAPPING_ALTERNATION, ADJACENT_OVERLAP, PATTERN_TOO_LONG).
 */
export function checkRegex(pattern: string): void {
  if (checked.has(pattern)) return
  if (Array.from(pattern).length > MAX_PATTERN_CODE_POINTS) {
    fail("PATTERN_TOO_LONG", `pattern exceeds ${MAX_PATTERN_CODE_POINTS} code points`)
  }
  walk(new Parser(pattern).parse())
  if (checked.size >= CACHE_LIMIT) checked.clear()
  checked.add(pattern)
}

/** Compiles a checked pattern in Unicode mode with no flags (cached; stateless without g/y). */
export function compileRegex(pattern: string): RegExp {
  const cached = compiled.get(pattern)
  if (cached !== undefined) return cached
  let re: RegExp
  try {
    re = new RegExp(pattern, "u")
  } catch (error) {
    throw new FunctionError({
      functionName: "regex",
      message: `regex: UNSUPPORTED_SYNTAX: invalid pattern ${JSON.stringify(pattern)}`,
      cause: error,
    })
  }
  if (compiled.size >= CACHE_LIMIT) compiled.clear()
  compiled.set(pattern, re)
  return re
}
