/**
 * The page of `layout.ts`: shows the components in the URL's hash (`{components, data}`). `?wrap=`
 * mounts the app in an element that clips: a scroll area or a transformed box.
 */
import "../src/styles.css"
import { msg } from "@tswebui/agent/msg"
import type { A2UIAgent } from "@tswebui/protocol/agent"
import { A2UIApp, inProcessConnection } from "@tswebui/react"
import { createRoot } from "react-dom/client"
import { installRuian } from "../src/exampleServices"

const { components, data } = JSON.parse(decodeURIComponent(location.hash.slice(1)))

const agent: A2UIAgent = {
  start: () => [msg.surface("main", { components, dataModel: data })],
  onAction: () => [],
}

const WRAPS: Record<string, object> = {
  scroll: { height: 320, overflow: "auto" },
  transform: { height: 320, overflow: "hidden", transform: "translate(8px, 8px)" },
}

installRuian()
const root = document.getElementById("root")
if (!root) throw new Error("#root element missing in layout.html")
Object.assign(root.style, { width: "900px" })
createRoot(root).render(
  <div style={WRAPS[new URLSearchParams(location.search).get("wrap") ?? ""] ?? { padding: 16 }}>
    <A2UIApp connection={inProcessConnection(agent)} />
  </div>
)
