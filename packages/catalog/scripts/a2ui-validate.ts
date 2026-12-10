/**
 * `pnpm a2ui:validate [--json] <file.json | ->` checks A2UI server messages an agent wants to send
 * against the TSWebUI catalog (`validateAgentMessages`). `-` reads stdin.
 *
 * Output: one line per finding plus a hint line (default) or the findings as a JSON array
 * (`--json`). Exit code 0 without errors (warnings are fine), 1 with errors, 2 on a usage error.
 * No network access: Vite runs in middleware mode only to load the TypeScript catalog sources
 * (they use extensionless imports, which Node type stripping cannot resolve).
 */
import { readFile } from "node:fs/promises"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import type * as Validate from "@tswebui/schemas/agent/validateMessages"
import type * as Discover from "@tswebui/schemas/discover.node"
import { createServer } from "vite"

const SCRIPTS_DIR = dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = join(SCRIPTS_DIR, "..", "..", "..")
const SCHEMAS_DIR = join(REPO_ROOT, "packages", "schemas")

export const USAGE = "Usage: pnpm a2ui:validate [--json] <file.json | ->   (- reads stdin)"

export type CliIo = {
  readonly stdout: (text: string) => void
  readonly stderr: (text: string) => void
  readonly readStdin: () => Promise<string>
  /** Base directory of a relative file argument. */
  readonly cwd: string
}

type Loaded = {
  readonly validate: typeof Validate
  readonly context: Validate.AgentValidationContext
}

/** Loads the validator and builds the catalog from the component schemas (`buildCatalog()`). */
async function load(): Promise<Loaded> {
  const server = await createServer({
    root: REPO_ROOT,
    configFile: false,
    logLevel: "error",
    appType: "custom",
    server: { middlewareMode: true, hmr: false, ws: false },
    optimizeDeps: { noDiscovery: true, include: [] },
  })
  try {
    const validate = (await server.ssrLoadModule(
      join(SCHEMAS_DIR, "src", "agent", "validateMessages.ts")
    )) as typeof Validate
    const discover = (await server.ssrLoadModule(
      join(SCHEMAS_DIR, "src", "discover.node.ts")
    )) as typeof Discover
    const components = await discover.discoverNode()
    return { validate, context: validate.createAgentValidationContext({ components }) }
  } finally {
    await server.close()
  }
}

type Args = { readonly json: boolean; readonly file: string } | { readonly help: true }

function parseArgs(argv: readonly string[]): Args | undefined {
  let json = false
  const files: string[] = []
  for (const arg of argv) {
    if (arg === "--json") json = true
    else if (arg === "--help" || arg === "-h") return { help: true }
    else if (arg === "-" || !arg.startsWith("-")) files.push(arg)
    else return undefined
  }
  const [file] = files
  return files.length === 1 && file !== undefined ? { json, file } : undefined
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = []
  for await (const chunk of process.stdin) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : (chunk as Buffer))
  }
  return Buffer.concat(chunks).toString("utf8")
}

const defaultIo = (): CliIo => ({
  stdout: (text) => process.stdout.write(text),
  stderr: (text) => process.stderr.write(text),
  readStdin,
  // pnpm runs scripts in the repository root; INIT_CWD is where the user called pnpm.
  cwd: process.env.INIT_CWD ?? process.cwd(),
})

/** Runs the CLI and returns the exit code (0 ok, 1 errors found, 2 usage error). */
export async function main(argv: readonly string[], io: CliIo = defaultIo()): Promise<number> {
  const args = parseArgs(argv)
  if (args === undefined) {
    io.stderr(`${USAGE}\n`)
    return 2
  }
  if ("help" in args) {
    io.stdout(`${USAGE}\n`)
    return 0
  }
  let text: string
  try {
    text =
      args.file === "-" ? await io.readStdin() : await readFile(resolve(io.cwd, args.file), "utf8")
  } catch (error) {
    io.stderr(
      `Cannot read ${args.file}: ${error instanceof Error ? error.message : String(error)}\n`
    )
    return 2
  }
  const { validate, context } = await load()
  const findings = validate.validateAgentMessages(text, { context })
  io.stdout(
    args.json ? `${JSON.stringify(findings, null, 2)}\n` : validate.formatFindings(findings)
  )
  return validate.hasErrors(findings) ? 1 : 0
}

const entry = process.argv[1]
if (entry !== undefined && import.meta.url === pathToFileURL(resolve(entry)).href) {
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code
    },
    (error: unknown) => {
      console.error(error)
      process.exitCode = 1
    }
  )
}
