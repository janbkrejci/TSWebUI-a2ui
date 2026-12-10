import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { type CliIo, main, USAGE } from "./a2ui-validate"

// In-process tests of the argument handling: every case returns before the Vite load, so no spawn
// is needed. The one end-to-end spawn lives in packages/schemas/src/agent/validateMessages.test.ts.
const SCRIPTS_DIR = fileURLToPath(new URL(".", import.meta.url))

const captureIo = () => {
  const out: string[] = []
  const err: string[] = []
  const io: CliIo = {
    stdout: (text) => {
      out.push(text)
    },
    stderr: (text) => {
      err.push(text)
    },
    readStdin: async () => {
      throw new Error("stdin not expected")
    },
    cwd: SCRIPTS_DIR,
  }
  return { io, out, err }
}

describe("a2ui-validate argument handling", () => {
  it.each([[[]], [["a.json", "b.json"]], [["--bogus", "a.json"]]])(
    "exits 2 with the usage line on %j",
    async (argv: string[]) => {
      const { io, out, err } = captureIo()
      expect(await main(argv, io)).toBe(2)
      expect(err.join("")).toBe(`${USAGE}\n`)
      expect(out).toEqual([])
    }
  )

  it("exits 2 when the file cannot be read", async () => {
    const { io, out, err } = captureIo()
    expect(await main(["does-not-exist.json"], io)).toBe(2)
    expect(err.join("")).toContain("Cannot read does-not-exist.json")
    expect(out).toEqual([])
  })

  it("--help prints the usage on stdout and exits 0", async () => {
    const { io, out, err } = captureIo()
    expect(await main(["--help"], io)).toBe(0)
    expect(out.join("")).toBe(`${USAGE}\n`)
    expect(err).toEqual([])
  })
})
