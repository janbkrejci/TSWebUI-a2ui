/**
 * The GitHub Pages site of the public repository: `pnpm kit:site <out>`. It holds the catalog
 * snapshot exactly at the path of its `catalogId` (with `rules.txt`, `llms.txt` and the examples
 * beside it), the showcase under `showcase/` and the guides of `tswebui-docs/` as HTML under
 * `docs/`. The public `pages.yml` deploys it.
 */
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { dirname, join, posix, relative, resolve } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { createElement, type ReactElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { build } from "vite"
import { ROOT } from "./build.ts"
import { PUBLIC_REPO } from "./pack.ts"

const CATALOG_DIR = "packages/catalog/catalogs/tswebui/v1"
const DOCS_DIR = "tswebui-docs"
const NPM_SCOPE = "https://www.npmjs.com/org/tswebui"

export interface SiteOptions {
  readonly root?: string
  /** Whether the showcase is built into `showcase/` (default true). */
  readonly showcase?: boolean
}

/** The site base and the catalog path of a `catalogId` `https://<owner>.github.io/<repo>/<path>`. */
export function sitePaths(catalogId: string): { base: string; catalogPath: string } {
  const match = /^https:\/\/[a-z0-9-]+\.github\.io\/([^/]+)\/(.+)$/i.exec(catalogId)
  if (match === null) {
    throw new Error(`kit: the catalogId ${catalogId} is not https://<owner>.github.io/<repo>/…`)
  }
  return { base: `/${match[1]}/`, catalogPath: match[2] ?? "" }
}

/** The page of a guide: `tswebui-docs/a/b.md` is `docs/a/b.html`, a README is `index.html`. */
export const pageOf = (doc: string): string =>
  `docs/${posix
    .relative(DOCS_DIR, doc)
    .replace(/(^|\/)README\.md$/, "$1index.html")
    .replace(/\.md$/, ".html")}`

/**
 * A link of the guide `doc` as the site serves it: a guide becomes its page, any other file of the
 * repository its page on GitHub; absolute URLs and anchors stay.
 */
export function siteLink(doc: string, url: string): string {
  if (
    url === "" ||
    url.startsWith("#") ||
    /^[a-z][a-z0-9+.-]*:/i.test(url) ||
    url.startsWith("/")
  ) {
    return url
  }
  const [path = "", anchor] = url.split(/(?=#)/)
  const target = posix.normalize(posix.join(posix.dirname(doc), path))
  if (target.startsWith(`${DOCS_DIR}/`) && target.endsWith(".md")) {
    return `${posix.relative(posix.dirname(pageOf(doc)), pageOf(target))}${anchor ?? ""}`
  }
  return `${PUBLIC_REPO}/blob/main/${target}${anchor ?? ""}`
}

interface MarkdownProps {
  readonly children?: string
  readonly remarkPlugins: readonly unknown[]
  readonly urlTransform: (url: string) => string
}

interface MarkdownModules {
  readonly Markdown: (props: MarkdownProps) => ReactElement
  readonly remarkGfm: unknown
}

/** react-markdown and remark-gfm, dependencies of the catalog, not of the repository root. */
async function markdownModules(root: string): Promise<MarkdownModules> {
  const require = createRequire(join(root, "packages/catalog/package.json"))
  const load = async (name: string): Promise<{ default: unknown }> =>
    (await import(pathToFileURL(require.resolve(name)).href)) as { default: unknown }
  return {
    Markdown: (await load("react-markdown")).default as MarkdownModules["Markdown"],
    remarkGfm: (await load("remark-gfm")).default,
  }
}

const escapeHtml = (text: string): string =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")

const STYLE = [
  "body{font:16px/1.6 system-ui,sans-serif;max-width:52rem;margin:2rem auto;padding:0 1rem;color:#1f2328}",
  "pre{background:#f6f8fa;padding:1rem;overflow:auto}code{font-family:ui-monospace,monospace}",
  "table{border-collapse:collapse}td,th{border:1px solid #d0d7de;padding:.25rem .5rem}",
  "a{color:#0969da}nav{margin-bottom:1.5rem}",
].join("")

function page(title: string, home: string, body: string): string {
  return [
    "<!doctype html>",
    '<html lang="en">',
    "<head>",
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${escapeHtml(title)}</title>`,
    `<style>${STYLE}</style>`,
    "</head>",
    "<body>",
    `<nav><a href="${home}">TSWebUI-a2ui</a></nav>`,
    body,
    "</body>",
    "</html>",
    "",
  ].join("\n")
}

const walk = (dir: string): string[] =>
  (readdirSync(dir, { recursive: true }) as string[]).map((file) => file.split("\\").join("/"))

async function renderDocs(root: string, out: string): Promise<void> {
  const { Markdown, remarkGfm } = await markdownModules(root)
  const docs = walk(join(root, DOCS_DIR))
    .filter((file) => file.endsWith(".md"))
    .map((file) => `${DOCS_DIR}/${file}`)
  for (const doc of docs) {
    const source = readFileSync(join(root, doc), "utf8")
    const title = /^#\s+(.+)$/m.exec(source)?.[1]?.trim() ?? doc
    const body = renderToStaticMarkup(
      createElement(
        Markdown,
        { remarkPlugins: [remarkGfm], urlTransform: (url: string) => siteLink(doc, url) },
        source
      )
    )
    const target = join(out, pageOf(doc))
    mkdirSync(dirname(target), { recursive: true })
    const home = posix.relative(posix.dirname(pageOf(doc)), "index.html")
    writeFileSync(target, page(title, home, body))
  }
}

function index(catalogPath: string): string {
  const catalogDir = posix.dirname(catalogPath)
  const links: [string, string][] = [
    ["showcase/", "Showcase: every component, live"],
    [catalogPath, "The catalog (catalog.json)"],
    [`${catalogDir}/rules.txt`, "The catalog's rules for agents (rules.txt)"],
    [`${catalogDir}/llms.txt`, "The catalog for language models (llms.txt)"],
    ["docs/", "Guides"],
    [PUBLIC_REPO, "Source repository"],
    [NPM_SCOPE, "Packages on npm"],
  ]
  const items = links
    .map(([href, label]) => `<li><a href="${escapeHtml(href)}">${escapeHtml(label)}</a></li>`)
    .join("\n")
  return page("TSWebUI-a2ui", "./", `<h1>TSWebUI-a2ui</h1>\n<ul>\n${items}\n</ul>`)
}

/** Builds the site into `out`. */
export async function buildSite(out: string, options: SiteOptions = {}): Promise<void> {
  const { root = ROOT, showcase = true } = options
  const catalog = JSON.parse(readFileSync(join(root, CATALOG_DIR, "catalog.json"), "utf8")) as {
    catalogId?: string
  }
  const { base, catalogPath } = sitePaths(catalog.catalogId ?? "")
  mkdirSync(out, { recursive: true })
  cpSync(join(root, CATALOG_DIR), join(out, posix.dirname(catalogPath)), { recursive: true })
  if (!existsSync(join(out, catalogPath))) {
    throw new Error(`kit: the catalog is not at ${catalogPath} of the site`)
  }
  if (showcase) {
    await build({
      configFile: join(root, "packages/showcase/vite.config.ts"),
      base: `${base}showcase/`,
      logLevel: "warn",
      build: { outDir: join(out, "showcase"), emptyOutDir: true },
    })
  }
  await renderDocs(root, out)
  writeFileSync(join(out, "index.html"), index(catalogPath))
  writeFileSync(join(out, ".nojekyll"), "")
  console.log(`kit: site written to ${relative(process.cwd(), out) || "."}`)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dir = process.argv[2]
  if (dir === undefined) {
    console.error("usage: pnpm kit:site <out>")
    process.exitCode = 1
  } else {
    await buildSite(resolve(process.env.INIT_CWD ?? process.cwd(), dir))
  }
}
