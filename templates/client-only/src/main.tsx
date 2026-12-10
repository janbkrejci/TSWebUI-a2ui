import "@tswebui/react/styles.css"
import { withLanguage } from "@tswebui/agent/language"
import { A2UIApp, inProcessConnection } from "@tswebui/react"
import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { agent } from "./agent"

const connection = inProcessConnection(withLanguage(agent))

const root = document.getElementById("root")
if (!root) throw new Error("#root element missing in index.html")
createRoot(root).render(
  <StrictMode>
    <A2UIApp connection={connection} />
  </StrictMode>
)
