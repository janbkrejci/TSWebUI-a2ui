/**
 * Agent-relative service URLs (decisions.md D43). Components that call agent services (upload, RÚIAN)
 * take the endpoint as a prop with a relative default such as `/api/uploads`. `resolveAgentUrl`
 * joins a relative path to the agent server's base URL; an absolute URL stays unchanged.
 * `AgentUrlProvider` supplies the base; without it a path stays relative to the page origin.
 */

import { createContext, createElement, type ReactElement, type ReactNode, useContext } from "react"

/** `scheme:` (http:, https:, data:, blob:, …) or protocol-relative `//host`. */
const ABSOLUTE_URL = /^(?:[a-z][a-z\d+.-]*:|\/\/)/i

/**
 * `path` joined to `baseUrl` with exactly one slash between them. An absolute `path`, or an
 * undefined or blank `baseUrl`, returns `path` unchanged. Pure.
 */
export function resolveAgentUrl(path: string, baseUrl: string | undefined): string {
  if (ABSOLUTE_URL.test(path)) return path
  const base = baseUrl?.trim().replace(/\/+$/, "") ?? ""
  if (base === "") return path
  return `${base}/${path.replace(/^\/+/, "")}`
}

const AgentUrlContext = createContext<string | undefined>(undefined)

/** Supplies the agent server's base URL (for example `""` or `"http://localhost:8787"`). */
export function AgentUrlProvider(props: { baseUrl: string; children?: ReactNode }): ReactElement {
  return createElement(AgentUrlContext.Provider, { value: props.baseUrl }, props.children)
}

/** `path` resolved against the provided agent base URL. */
export function useAgentUrl(path: string): string {
  return resolveAgentUrl(path, useContext(AgentUrlContext))
}
