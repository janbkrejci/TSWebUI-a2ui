/**
 * The document of one live example (`example.html?component=&example=&theme=&lang=`). The showcase
 * opens it for the examples that are a whole application frame.
 */
import "./styles.css"
import { setSkin } from "@tswebui/catalog/runtime/skin"
import { SKIN_STORAGE_KEY } from "@tswebui/catalog/runtime/storage"
import type { A2UIClient } from "@tswebui/renderer/core/client"
import { loadExamples } from "@tswebui/schemas/build/examples"
import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { installRuian } from "./exampleServices"
import { LiveExample } from "./LiveExample"
import { EXAMPLE_EVENT, type ShownExample } from "./shownExample"

/** Tells the showcase around this document what its inspector shows. */
function reportClient(client: A2UIClient): void {
  const detail: ShownExample = { client, window }
  window.frameElement?.dispatchEvent(new CustomEvent(EXAMPLE_EVENT, { detail }))
}

// The showcase stores its skin when it changes; this document's own storage has only the first one.
window.addEventListener("storage", ({ key, newValue }) => {
  if (key === SKIN_STORAGE_KEY) setSkin(newValue === null ? null : JSON.parse(newValue).skin)
})

const query = new URLSearchParams(location.search)
const component = query.get("component")
const name = query.get("example")
const example = loadExamples().find((item) => item.component === component && item.name === name)

const root = document.getElementById("root")
if (!root) throw new Error("#root element missing in example.html")
if (example === undefined) {
  root.textContent = `No example "${name}" of component "${component}".`
} else {
  if (import.meta.env.PROD) installRuian()
  createRoot(root).render(
    <StrictMode>
      <div className="p-4">
        <LiveExample example={example} embedded={false} onClient={reportClient} />
      </div>
    </StrictMode>
  )
}
