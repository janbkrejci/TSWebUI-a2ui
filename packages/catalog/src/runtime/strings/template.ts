/**
 * ICU-like message templates (catalog.md F9): a subset of ICU MessageFormat.
 *
 *  - plain text (no escaping; literal `{` and `}` are not supported),
 *  - `{name}`: a simple argument; a missing value stays as written,
 *  - `{name, plural, =0 {…} one {…} few {…} many {…} other {…}}`: `=N` matches first,
 *    then the `Intl.PluralRules` category; a missing category falls back to the
 *    required `other`. A branch holds text, `#` (the value) and `{arg}`, never a
 *    nested plural.
 *
 * Pure: no React, no DOM. Numbers are rendered with `String`; locale number
 * formatting is the caller's job.
 */

export type TemplateParams = Readonly<Record<string, string | number>>
export type ArgKind = "simple" | "plural"

export type TemplateNode =
  | { readonly type: "text"; readonly value: string }
  | { readonly type: "arg"; readonly name: string }
  | { readonly type: "pound" }
  | {
      readonly type: "plural"
      readonly name: string
      readonly branches: Readonly<Record<string, TemplateAst>>
    }

export type TemplateAst = readonly TemplateNode[]

const NAME = /[A-Za-z_][A-Za-z0-9_]*/y
const SELECTOR = /=\d+|zero|one|two|few|many|other/y

class Parser {
  private i = 0
  constructor(private readonly src: string) {}

  fail(msg: string): never {
    throw new Error(`Invalid template (${msg} at ${this.i}): ${this.src}`)
  }

  private ws(): void {
    while (this.i < this.src.length && /\s/.test(this.src.charAt(this.i))) this.i++
  }

  private match(re: RegExp): string | null {
    re.lastIndex = this.i
    const m = re.exec(this.src)
    if (!m) return null
    this.i += m[0].length
    return m[0]
  }

  private expect(ch: string): void {
    if (this.src.charAt(this.i) !== ch) this.fail(`expected "${ch}"`)
    this.i++
  }

  /** Nodes up to the end (top level) or up to the closing `}` of a branch (not consumed). */
  nodes(inBranch: boolean): TemplateNode[] {
    const out: TemplateNode[] = []
    let text = ""
    const flush = (): void => {
      if (text) out.push({ type: "text", value: text })
      text = ""
    }
    while (this.i < this.src.length) {
      const ch = this.src.charAt(this.i)
      if (ch === "}") {
        if (!inBranch) this.fail('unbalanced "}"')
        break
      }
      if (ch === "#" && inBranch) {
        flush()
        out.push({ type: "pound" })
        this.i++
        continue
      }
      if (ch === "{") {
        flush()
        out.push(this.argument(inBranch))
        continue
      }
      text += ch
      this.i++
    }
    if (inBranch && this.i >= this.src.length) this.fail('unbalanced "{"')
    flush()
    return out
  }

  private argument(inBranch: boolean): TemplateNode {
    this.expect("{")
    this.ws()
    const name = this.match(NAME) ?? this.fail("expected an argument name")
    this.ws()
    if (this.src.charAt(this.i) === "}") {
      this.i++
      return { type: "arg", name }
    }
    this.expect(",")
    this.ws()
    const kind = this.match(NAME)
    if (kind !== "plural") this.fail(`unknown argument kind "${kind ?? ""}"`)
    if (inBranch) this.fail("nested plural")
    this.ws()
    this.expect(",")
    const branches: Record<string, TemplateAst> = {}
    for (;;) {
      this.ws()
      if (this.i >= this.src.length) this.fail('unbalanced "{"')
      if (this.src.charAt(this.i) === "}") {
        this.i++
        break
      }
      const selector = this.match(SELECTOR) ?? this.fail("expected a plural selector")
      this.ws()
      this.expect("{")
      branches[selector] = this.nodes(true)
      this.expect("}")
    }
    if (!("other" in branches)) this.fail('plural without "other"')
    return { type: "plural", name, branches }
  }
}

const astCache = new Map<string, TemplateAst>()

/** Parse once (cached); throws an Error naming the template on malformed input. */
export function parseTemplate(template: string): TemplateAst {
  const cached = astCache.get(template)
  if (cached) return cached
  const ast = new Parser(template).nodes(false)
  astCache.set(template, ast)
  return ast
}

/** Argument name -> kind, including simple arguments used inside plural branches. */
export function templateArgs(template: string): ReadonlyMap<string, ArgKind> {
  const args = new Map<string, ArgKind>()
  const walk = (ast: TemplateAst): void => {
    for (const node of ast) {
      if (node.type === "arg") {
        if (!args.has(node.name)) args.set(node.name, "simple")
      } else if (node.type === "plural") {
        args.set(node.name, "plural")
        for (const branch of Object.values(node.branches)) walk(branch)
      }
    }
  }
  walk(parseTemplate(template))
  return args
}

const rulesCache = new Map<string, Intl.PluralRules>()

function pluralRules(locale: string): Intl.PluralRules {
  let rules = rulesCache.get(locale)
  if (!rules) {
    rules = new Intl.PluralRules(locale)
    rulesCache.set(locale, rules)
  }
  return rules
}

function render(
  ast: TemplateAst,
  params: TemplateParams | undefined,
  locale: string,
  pound: string
): string {
  let out = ""
  for (const node of ast) {
    switch (node.type) {
      case "text":
        out += node.value
        break
      case "pound":
        out += pound
        break
      case "arg": {
        const v = params?.[node.name]
        out += v === undefined ? `{${node.name}}` : String(v)
        break
      }
      case "plural": {
        const raw = params?.[node.name]
        const n = raw === undefined ? Number.NaN : Number(raw)
        let branch: TemplateAst | undefined
        if (!Number.isNaN(n)) {
          branch = node.branches[`=${n}`] ?? node.branches[pluralRules(locale).select(n)]
        }
        branch ??= node.branches.other ?? []
        const hash = Number.isNaN(n) ? (raw === undefined ? "#" : String(raw)) : String(n)
        out += render(branch, params, locale, hash)
        break
      }
    }
  }
  return out
}

/** Render `template` with `params`; `locale` is the BCP 47 tag used for plural rules. */
export function formatTemplate(
  template: string,
  params: TemplateParams | undefined,
  locale: string
): string {
  return render(parseTemplate(template), params, locale, "#")
}
