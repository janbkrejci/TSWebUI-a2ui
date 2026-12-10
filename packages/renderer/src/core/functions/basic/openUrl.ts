/** The `openUrl` function of the basic catalog (architecture.md §1.9). */
import { type A2uiFunction, FunctionError } from "../registry"

const fail = (message: string, cause?: unknown): never => {
  throw new FunctionError({ functionName: "openUrl", message: `openUrl: ${message}`, cause })
}

/** Opens an http(s) URL (relative ones resolved against the base) through `ctx.openUrl`. */
export const openUrl: A2uiFunction = {
  name: "openUrl",
  returnType: "void",
  requiresUserActivation: true,
  execute(args, ctx) {
    const url = args.url
    if (typeof url !== "string") return fail("url must be a string")
    const base = ctx.baseUrl ?? (typeof location === "undefined" ? undefined : location.href)
    let target: URL
    try {
      target = new URL(url, base)
    } catch (error) {
      return fail(`invalid URL ${JSON.stringify(url)}`, error)
    }
    if (target.protocol !== "http:" && target.protocol !== "https:") {
      return fail(`scheme ${JSON.stringify(target.protocol)} is not allowed`)
    }
    if (ctx.openUrl === undefined) return fail("no URL opener is configured")
    ctx.openUrl(target.href)
    return undefined
  },
}

/**
 * Opens a vetted URL in a new window without opener or referrer. The React layer injects it as
 * `ctx.openUrl`; the core never calls it itself, so the core stays DOM-free at runtime.
 */
export function openInNewWindow(url: string): void {
  window.open(url, "_blank", "noopener,noreferrer")
}
