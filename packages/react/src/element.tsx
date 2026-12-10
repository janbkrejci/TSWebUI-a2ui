/**
 * `<tswebui-app>` (decisions.md D42, D43): `A2UIApp` as a custom element for hosts without React.
 * No Shadow DOM, so the page's TSWebUI stylesheet applies. Attributes: `endpoint` (an
 * `httpConnection` URL, default `/a2ui`), `base` (default "/") and `devtools` (boolean). The JS
 * property `connection` takes any `A2UIConnection` and wins over `endpoint`.
 */
import { createRoot, type Root } from "react-dom/client"
import { A2UIApp } from "./A2UIApp"
import { type A2UIConnection, httpConnection } from "./connection"

export const DEFAULT_ELEMENT_NAME = "tswebui-app"

const OBSERVED = ["endpoint", "base", "devtools"] as const

/** The element's own API besides `HTMLElement`. */
export interface A2UIElement extends HTMLElement {
  connection: A2UIConnection | undefined
}

/** The element class; built on demand so importing this module needs no DOM. */
function createElementClass(): CustomElementConstructor {
  return class extends HTMLElement implements A2UIElement {
    static readonly observedAttributes: readonly string[] = OBSERVED

    #root: Root | undefined
    #connection: A2UIConnection | undefined
    /** The `httpConnection` of the current `endpoint`, kept so its key stays stable. */
    #endpointConnection: { endpoint: string; connection: A2UIConnection } | undefined

    get connection(): A2UIConnection | undefined {
      return this.#connection
    }

    set connection(value: A2UIConnection | undefined) {
      this.#connection = value
      this.#render()
    }

    connectedCallback(): void {
      this.#root ??= createRoot(this)
      this.#render()
    }

    disconnectedCallback(): void {
      this.#root?.unmount()
      this.#root = undefined
    }

    attributeChangedCallback(): void {
      this.#render()
    }

    #httpConnection(): A2UIConnection {
      const endpoint = this.getAttribute("endpoint") ?? undefined
      const key = endpoint ?? ""
      if (this.#endpointConnection?.endpoint !== key) {
        this.#endpointConnection = { endpoint: key, connection: httpConnection(endpoint) }
      }
      return this.#endpointConnection.connection
    }

    #render(): void {
      if (this.#root === undefined) return
      const base = this.getAttribute("base")
      this.#root.render(
        <A2UIApp
          connection={this.#connection ?? this.#httpConnection()}
          {...(base === null ? {} : { base })}
          devtools={this.hasAttribute("devtools")}
        />
      )
    }
  }
}

/** Registers `<tswebui-app>` (or `name`) once; later calls are no-ops. */
export function defineA2UIElement(name: string = DEFAULT_ELEMENT_NAME): void {
  if (customElements.get(name) === undefined) {
    customElements.define(name, createElementClass())
  }
}
