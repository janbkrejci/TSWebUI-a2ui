/**
 * Prints the release notes of a version as Markdown on stdout: `pnpm kit:release-notes <version>`.
 * They are the version's section of `packages/CHANGELOG.md` and the line that installs it. The public
 * repository's `.github/workflows/release.yml` uses them as the text of the GitHub Release of the tag
 * `v<version>`. A version without its section in the changelog is an error.
 */
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { ROOT } from "./build.ts"

const VERSION = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/

/** The version without a leading `v`; throws when it is not a version. */
function versionOf(arg: string): string {
  const version = arg.replace(/^v/, "")
  if (!VERSION.test(version)) throw new Error(`kit: ${arg} is not a version`)
  return version
}

/** The body of the changelog section `## [<version>]`, without its heading, trimmed; throws when missing. */
export function changelogSection(changelog: string, version: string): string {
  const plain = versionOf(version)
  const lines = changelog.split(/\r?\n/)
  const start = lines.findIndex((line) => line.startsWith(`## [${plain}]`))
  if (start < 0) throw new Error(`kit: packages/CHANGELOG.md has no section [${plain}]`)
  const rest = lines.slice(start + 1)
  const end = rest.findIndex((line) => /^## /.test(line))
  return (end < 0 ? rest : rest.slice(0, end)).join("\n").trim()
}

/** The release notes: the section, a blank line, then the install line in a sh block. */
export function releaseNotes(changelog: string, version: string): string {
  const body = changelogSection(changelog, version)
  const install = `\`\`\`sh\nnpm install @tswebui/react@${versionOf(version)}\n\`\`\`\n`
  return body === "" ? install : `${body}\n\n${install}`
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const arg = process.argv[2]
  if (arg === undefined) {
    console.error("usage: pnpm kit:release-notes <version>")
    process.exit(1)
  }
  try {
    const changelog = readFileSync(join(ROOT, "packages/CHANGELOG.md"), "utf8")
    process.stdout.write(releaseNotes(changelog, arg))
  } catch (error) {
    console.error((error as Error).message)
    process.exit(1)
  }
}
