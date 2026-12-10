import "@tswebui/react/styles.css"
import { A2UIApp } from "@tswebui/react"
import { StrictMode } from "react"
import { createRoot } from "react-dom/client"

const root = document.getElementById("root")
if (!root) throw new Error("#root element missing in index.html")
// Default connection: httpConnection("/a2ui"), proxied to the agent server (vite.config.ts).
createRoot(root).render(
  <StrictMode>
    <A2UIApp />
  </StrictMode>
)
