/**
 * A small npm registry in memory, for the tests and `pnpm kit:rehearse` only. It behaves like a
 * real registry where it matters: a path per owner, every request needs the token, and a published
 * version cannot be published again.
 */
import { createServer, type IncomingMessage } from "node:http"
import type { AddressInfo } from "node:net"

const PATH = "/api/packages/test/npm/"

interface Packument {
  readonly name: string
  readonly versions: Record<string, { dist: { tarball: string } }>
  readonly "dist-tags": Record<string, string>
  readonly _attachments?: Record<string, { readonly data: string }>
}

export interface LocalRegistry {
  readonly url: string
  readonly token: string
  /** The stored tarballs by `<package name>@<version>`. */
  readonly tarballs: ReadonlyMap<string, Buffer>
  close(): Promise<void>
}

async function bodyOf(request: IncomingMessage): Promise<Packument> {
  const chunks: Buffer[] = []
  for await (const chunk of request) chunks.push(chunk as Buffer)
  return JSON.parse(Buffer.concat(chunks).toString("utf8")) as Packument
}

export async function startRegistry(): Promise<LocalRegistry> {
  const token = "local-registry-token"
  const packages = new Map<string, Packument>()
  const tarballs = new Map<string, Buffer>()
  let url = ""

  async function answer(request: IncomingMessage): Promise<[number, string | Buffer]> {
    const path = decodeURIComponent(request.url ?? "")
    if (request.headers.authorization !== `Bearer ${token}`) return [401, "{}"]
    if (!path.startsWith(PATH)) return [404, "{}"]
    const [name = "", file] = path.slice(PATH.length).split("/-/")

    if (request.method === "GET") {
      const found = file === undefined ? packages.get(name) : tarballs.get(`${name}@${file}`)
      if (found === undefined) return [404, "{}"]
      return [200, Buffer.isBuffer(found) ? found : JSON.stringify(found)]
    }
    if (request.method !== "PUT") return [405, "{}"]

    const body = await bodyOf(request)
    const [version = ""] = Object.keys(body.versions)
    const manifest = body.versions[version]
    const [attachment] = Object.values(body._attachments ?? {})
    if (manifest === undefined || attachment === undefined) return [400, "{}"]
    const stored = packages.get(name)
    if (stored?.versions[version] !== undefined) return [409, "{}"]
    manifest.dist.tarball = `${url}${name}/-/${version}`
    tarballs.set(`${name}@${version}`, Buffer.from(attachment.data, "base64"))
    packages.set(name, {
      name,
      versions: { ...stored?.versions, [version]: manifest },
      "dist-tags": { ...stored?.["dist-tags"], ...body["dist-tags"] },
    })
    return [201, "{}"]
  }

  const server = createServer((request, response) => {
    answer(request)
      .catch((error: unknown): [number, string] => [500, String(error)])
      .then(([status, body]) => {
        const type = Buffer.isBuffer(body) ? "application/octet-stream" : "application/json"
        response.writeHead(status, { "content-type": type }).end(body)
      })
  })
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done))
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}${PATH}`
  return {
    url,
    token,
    tarballs,
    close: () =>
      new Promise((done) => {
        server.close(() => done())
        server.closeAllConnections()
      }),
  }
}
