/**
 * `pnpm kit:release-notes <version>`: the version's section of the changelog, exactly, with the
 * install line; a version without a section is an error.
 */
import { spawnSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { ROOT } from "./build.ts"
import { KIT_VERSION } from "./pack.ts"
import { changelogSection, releaseNotes } from "./release-notes.ts"

const FIXTURE = `# Changelog

Intro text.

## [Unreleased]

- Something not released.

## [1.2.0] - 2026-01-02

### Added

- A new component.

## [1.1.10] - 2025-12-01

- Ten.

## [1.1.1] - 2025-11-01

- One.

## [1.0.0] - 2025-10-01

- First.
`

describe("changelogSection", () => {
  it("returns exactly the version's section, not the next one", () => {
    expect(changelogSection(FIXTURE, "1.2.0")).toBe("### Added\n\n- A new component.")
  })

  it("does not take 1.1.10 for 1.1.1", () => {
    expect(changelogSection(FIXTURE, "1.1.1")).toBe("- One.")
    expect(changelogSection(FIXTURE, "1.1.10")).toBe("- Ten.")
  })

  it("runs the last section to the end of the file", () => {
    expect(changelogSection(FIXTURE, "1.0.0")).toBe("- First.")
  })

  it("accepts a version with a leading v", () => {
    expect(changelogSection(FIXTURE, "v1.2.0")).toBe(changelogSection(FIXTURE, "1.2.0"))
  })

  it("refuses a missing version and a non-version", () => {
    expect(() => changelogSection(FIXTURE, "9.9.9")).toThrow(/no section \[9\.9\.9\]/)
    expect(() => changelogSection(FIXTURE, "latest")).toThrow(/not a version/)
  })
})

describe("releaseNotes", () => {
  it("adds the install line after a blank line", () => {
    expect(releaseNotes(FIXTURE, "v1.2.0")).toBe(
      "### Added\n\n- A new component.\n\n```sh\nnpm install @tswebui/react@1.2.0\n```\n"
    )
  })

  it("is only the install line for an empty section", () => {
    expect(releaseNotes("## [2.0.0]\n\n## [1.0.0]\n", "2.0.0")).toBe(
      "```sh\nnpm install @tswebui/react@2.0.0\n```\n"
    )
  })

  it("has the notes of the current version in the real changelog", () => {
    const changelog = readFileSync(join(ROOT, "packages/CHANGELOG.md"), "utf8")
    const notes = releaseNotes(changelog, KIT_VERSION)
    expect(notes).toContain(`npm install @tswebui/react@${KIT_VERSION}`)
    expect(notes).not.toContain("## [")
  })
})

describe("pnpm kit:release-notes", () => {
  const cli = (version: string) =>
    spawnSync(
      process.execPath,
      ["--experimental-strip-types", "scripts/kit/release-notes.ts", version],
      { cwd: ROOT, encoding: "utf8" }
    )

  it("prints the notes of the current version", () => {
    const result = cli(KIT_VERSION)
    expect(result.status, result.stderr).toBe(0)
    expect(result.stdout.endsWith(`npm install @tswebui/react@${KIT_VERSION}\n\`\`\`\n`)).toBe(true)
  })

  it("fails for a version without a section", () => {
    const result = cli("9.9.9")
    expect(result.status).not.toBe(0)
    expect(result.stdout).toBe("")
    expect(result.stderr).toContain("9.9.9")
  })
})
