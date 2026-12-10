/**
 * Template parser of `formatString` (architecture.md §1.9).
 *
 * Grammar of an interpolation `${…}`: an absolute (`/a/b`) or relative (`a.b`, `./x`) path, a
 * string literal ('…' or "…"), a number, `true`/`false`/`null`, a function call with named
 * arguments (`fn(a: 1, b: /x, c: g())`, `@index()`) or a nested interpolation `${…}`. `\${` outside an
 * interpolation is a literal `${`. Nesting (interpolations and argument levels) is limited to
 * `MAX_TEMPLATE_DEPTH`. Failures throw `TemplateParseError` (conformance category ParseError).
 * DOM-free and React-free.
 */
import type { DataBinding, DynamicValue, FunctionCall } from "@tswebui/protocol/types"

/** Maximum nesting depth of interpolations and function-argument levels. */
export const MAX_TEMPLATE_DEPTH = 100

/** One parsed part: literal text, a number/boolean literal, a binding or a function call. */
export type TemplatePart = string | number | boolean | DataBinding | FunctionCall

/** A malformed template; `position` is the index where the error was detected. */
export class TemplateParseError extends Error {
  override readonly name = "TemplateParseError"
  readonly category = "ParseError"
  readonly position: number

  constructor(message: string, position: number) {
    super(message)
    this.position = position
  }
}

/** The value of one expression; `null` produces no part. */
type Expression = TemplatePart | null

const isDigit = (ch: string | undefined): boolean => ch !== undefined && ch >= "0" && ch <= "9"

/** UAX #31 identifier characters; `ch` is one code point. */
const isWordChar = (ch: string | undefined): boolean =>
  ch !== undefined && /^\p{XID_Continue}$/u.test(ch)

const isPathChar = (ch: string | undefined): boolean =>
  isWordChar(ch) || ch === "-" || ch === "." || ch === "/" || ch === "~"

const isWhitespace = (ch: string | undefined): boolean =>
  ch === " " || ch === "\t" || ch === "\n" || ch === "\r"

const STRING_ESCAPES: Readonly<Record<string, string>> = {
  n: "\n",
  t: "\t",
  r: "\r",
}

class Parser {
  readonly #src: string
  #pos = 0
  /** Start index of the outermost open interpolation (for "Unclosed interpolation"). */
  #openedAt = 0

  constructor(src: string) {
    this.#src = src
  }

  parse(): TemplatePart[] {
    const parts: TemplatePart[] = []
    let text = ""
    const flush = (): void => {
      if (text !== "") parts.push(text)
      text = ""
    }
    const src = this.#src
    while (this.#pos < src.length) {
      if (src.startsWith("\\${", this.#pos)) {
        text += "${"
        this.#pos += 3
      } else if (src.startsWith("${", this.#pos)) {
        this.#openedAt = this.#pos
        this.#pos += 2
        const value = this.#expression(1)
        this.#close()
        if (typeof value === "string") text += value
        else if (value !== null) {
          flush()
          parts.push(value)
        }
      } else {
        text += src[this.#pos]
        this.#pos += 1
      }
    }
    flush()
    return parts
  }

  #fail(message: string, position: number = this.#pos): never {
    throw new TemplateParseError(message, position)
  }

  #unclosed(): never {
    return this.#fail(`Unclosed interpolation starting at ${this.#openedAt}`)
  }

  #peek(offset = 0): string | undefined {
    return this.#src[this.#pos + offset]
  }

  #atEnd(): boolean {
    return this.#pos >= this.#src.length
  }

  /** Consumes code points while `accepts` holds; returns the consumed text. */
  #take(accepts: (ch: string | undefined) => boolean): string {
    const start = this.#pos
    while (!this.#atEnd()) {
      const ch = String.fromCodePoint(this.#src.codePointAt(this.#pos) as number)
      if (!accepts(ch)) break
      this.#pos += ch.length
    }
    return this.#src.slice(start, this.#pos)
  }

  #skipWhitespace(): void {
    while (isWhitespace(this.#peek())) this.#pos += 1
  }

  /** Skips whitespace and consumes the `}` closing an interpolation. */
  #close(): void {
    this.#skipWhitespace()
    if (this.#atEnd()) this.#unclosed()
    if (this.#peek() !== "}") {
      this.#fail(
        `Unexpected characters in interpolation: ${JSON.stringify(this.#src.slice(this.#pos))}`
      )
    }
    this.#pos += 1
  }

  #expression(depth: number): Expression {
    if (depth > MAX_TEMPLATE_DEPTH) {
      this.#fail(`Max recursion depth of ${MAX_TEMPLATE_DEPTH} exceeded`)
    }
    this.#skipWhitespace()
    if (this.#atEnd()) this.#unclosed()
    const ch = this.#peek()
    if (ch === "$" && this.#peek(1) === "{") {
      this.#pos += 2
      const value = this.#expression(depth + 1)
      this.#close()
      return value
    }
    if (ch === "'" || ch === '"') return this.#string(ch)
    if (this.#startsNumber()) return this.#number()
    return this.#identifier(depth)
  }

  #string(quote: string): string {
    const start = this.#pos
    this.#pos += 1
    let value = ""
    while (!this.#atEnd()) {
      const ch = this.#peek() as string
      this.#pos += 1
      if (ch === quote) return value
      if (ch === "\\") {
        if (this.#atEnd()) break
        const escaped = this.#peek() as string
        this.#pos += 1
        value += STRING_ESCAPES[escaped] ?? escaped
      } else {
        value += ch
      }
    }
    return this.#fail("Unterminated string literal", start)
  }

  #startsNumber(): boolean {
    let offset = 0
    const first = this.#peek()
    if (first === "+" || first === "-") offset = 1
    const ch = this.#peek(offset)
    if (isDigit(ch)) return true
    return ch === "." && isDigit(this.#peek(offset + 1))
  }

  /** `[+-]? ( digits ('.' digits*)? | '.' digits ) ( [eE] [+-]? digits )?` */
  #number(): number {
    const start = this.#pos
    const skipDigits = (): number => {
      const from = this.#pos
      while (isDigit(this.#peek())) this.#pos += 1
      return this.#pos - from
    }
    const invalid = (): never =>
      this.#fail(`Invalid number literal: ${this.#src.slice(start, this.#pos + 1)}`, start)
    if (this.#peek() === "+" || this.#peek() === "-") this.#pos += 1
    skipDigits()
    if (this.#peek() === ".") {
      this.#pos += 1
      skipDigits()
    }
    if (this.#peek() === "e" || this.#peek() === "E") {
      this.#pos += 1
      if (this.#peek() === "+" || this.#peek() === "-") this.#pos += 1
      if (skipDigits() === 0) invalid()
    }
    if (this.#peek() === ".") invalid()
    const text = this.#src.slice(start, this.#pos)
    const value = Number(text)
    if (!Number.isFinite(value)) this.#fail(`Number literal out of range: ${text}`, start)
    return value === 0 ? 0 : value
  }

  #identifier(depth: number): Expression {
    // A system function: `@index()`.
    const system = this.#peek() === "@" ? "@" : ""
    this.#pos += system.length
    const token = this.#take(isPathChar)
    if (token === "") {
      if (this.#atEnd()) this.#unclosed()
      this.#fail("Expected expression")
    }
    if (this.#peek() === "(") {
      this.#pos += 1
      return { "@call": system + token, args: this.#arguments(depth + 1) }
    }
    if (system !== "") this.#fail("Expected '(' after a system function name")
    if (token === "true") return true
    if (token === "false") return false
    if (token === "null") return null
    return { "@path": token }
  }

  /** Named arguments after `(`, up to and including `)`; a trailing comma is allowed. */
  #arguments(depth: number): NonNullable<FunctionCall["args"]> {
    const args: NonNullable<FunctionCall["args"]> = {}
    const seen = new Set<string>()
    for (;;) {
      this.#skipWhitespace()
      if (this.#atEnd()) this.#unclosed()
      if (this.#peek() === ")") {
        this.#pos += 1
        return args
      }
      const nameStart = this.#pos
      const name = this.#take(isWordChar)
      this.#skipWhitespace()
      if (this.#atEnd()) this.#unclosed()
      if (this.#peek() !== ":") this.#fail("Expected ':' after argument name")
      if (name === "") this.#fail("Expected argument name")
      this.#pos += 1
      if (seen.has(name)) this.#fail(`Duplicate argument name: ${name}`, nameStart)
      seen.add(name)
      // `null` is not a dynamic value: as an argument it is the empty string.
      const value = this.#expression(depth) ?? ""
      // defineProperty keeps names like `__proto__` an own data property (no prototype change).
      Object.defineProperty(args, name, {
        value: value satisfies DynamicValue,
        enumerable: true,
        writable: true,
        configurable: true,
      })
      this.#skipWhitespace()
      if (this.#atEnd()) this.#unclosed()
      const next = this.#peek()
      if (next === ",") this.#pos += 1
      else if (next !== ")") this.#fail("Expected ',' or ')' after function arguments")
    }
  }
}

/** Parses a formatString template into parts; throws `TemplateParseError`. */
export function parseTemplate(template: string): TemplatePart[] {
  return new Parser(template).parse()
}
