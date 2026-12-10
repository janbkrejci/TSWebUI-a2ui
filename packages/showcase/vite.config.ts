/**
 * The showcase: two documents, the app (`index.html`) and the one of a live example that is
 * an application frame (`example.html`). No @vitejs/plugin-react: Vite 8 transforms JSX itself (automatic runtime).
 */
import { copyFile, mkdir } from "node:fs/promises"
import { join, resolve } from "node:path"
import tailwindcss from "@tailwindcss/vite"
import { defineConfig, type Plugin } from "vite"
import { PREPAINT_SCRIPT } from "../catalog/src/runtime/prepaint.ts"
import { listComponentFolders } from "../schemas/src/discover.node.ts"
import { isInternalComponent } from "../schemas/src/schema/discovery.ts"

const ROOT = import.meta.dirname
const COMPONENTS_DIR = resolve(ROOT, "../schemas/src/components")

/** The theme before the first paint, in both documents; after the scripts they carry themselves. */
const prepaint: Plugin = {
  name: "showcase-prepaint",
  transformIndexHtml: () => [{ tag: "script", children: PREPAINT_SCRIPT, injectTo: "head" }],
}

/** Writes `<Component>/index.html`, so that a plain file server answers the path of every page. */
function componentDocuments(): Plugin {
  return {
    name: "showcase-component-documents",
    apply: "build",
    async writeBundle({ dir }) {
      if (dir === undefined) throw new Error("the showcase build has no output directory")
      const names = (await listComponentFolders(COMPONENTS_DIR)).filter(
        (name) => !isInternalComponent(name)
      )
      await Promise.all(
        names.map(async (name) => {
          await mkdir(join(dir, name), { recursive: true })
          await copyFile(join(dir, "index.html"), join(dir, name, "index.html"))
        })
      )
    },
  }
}

/**
 * `/api/ruian` of the development server: real addresses through the library's proxy. Vite loads
 * the proxy, because Node cannot resolve the extensionless imports of the workspace packages.
 */
function ruianProxy(): Plugin {
  return {
    name: "showcase-ruian",
    apply: "serve",
    configureServer(server) {
      const load = async () => {
        const proxy = (await server.ssrLoadModule(
          "@tswebui/agent/http/ruian"
        )) as typeof import("@tswebui/agent/http/ruian")
        return proxy.ruianRoutes()
      }
      let routes: ReturnType<typeof load> | undefined
      server.middlewares.use("/api/ruian", async (req, res, next) => {
        try {
          routes ??= load()
          const answer = await (await routes).request(req.url ?? "/", { method: req.method })
          res.statusCode = answer.status
          res.setHeader("content-type", answer.headers.get("content-type") ?? "text/plain")
          res.end(await answer.text())
        } catch (error) {
          next(error)
        }
      })
    },
  }
}

export default defineConfig({
  root: ROOT,
  plugins: [tailwindcss(), prepaint, componentDocuments(), ruianProxy()],
  // Reached only when the first Window opens, so the dependency scan misses it (see app/web).
  optimizeDeps: { include: ["@tswebui/catalog > react-rnd"] },
  server: { port: 5180 },
  build: {
    // `dist/types` is tsc's.
    outDir: "dist/site",
    rolldownOptions: {
      input: { index: resolve(ROOT, "index.html"), example: resolve(ROOT, "example.html") },
    },
  },
})
