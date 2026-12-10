import "./styles.css"
import { withLanguage } from "@tswebui/agent/language"
import { A2UIApp, inProcessConnection } from "@tswebui/react"
import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { agent } from "./agent"
import { config } from "./config"
import { installRuian } from "./exampleServices"

// The development server answers with real addresses (vite.config.ts); the static build has no server.
if (import.meta.env.PROD) installRuian()

const connection = inProcessConnection(withLanguage(agent))

const root = document.getElementById("root")
if (!root) throw new Error("#root element missing in index.html")
// validate: the page's validator knows the published catalog only, not the showcase's; the tests
// validate every page.
createRoot(root).render(
  <StrictMode>
    <A2UIApp
      connection={connection}
      config={config}
      base={import.meta.env.BASE_URL}
      validate={false}
    />
  </StrictMode>
)
