/** The page of `skins.ts`: an app without a TopBar whose agent sends the skin. */
import "../src/styles.css"
import { msg } from "@tswebui/agent/msg"
import type { A2UIAgent, AgentContext } from "@tswebui/protocol/agent"
import type { ComponentDef, JsonValue } from "@tswebui/protocol/types"
import { A2UIApp, inProcessConnection } from "@tswebui/react"
import { SKIN_POINTER } from "@tswebui/schemas/skin/tokens"
import { createRoot } from "react-dom/client"

declare global {
  interface Window {
    /** The agent writes a value to the skin's data path. */
    pushSkin(value: JsonValue): void
  }
}

const components: ComponentDef[] = [
  { id: "root", component: "Column", gap: "md", children: ["note", "dialog"] },
  { id: "note", component: "TextField", label: "Note", value: { "@path": "/note" } },
  { id: "dialog", component: "Modal", title: "Order", trigger: "open", content: "form" },
  {
    id: "open",
    component: "Button",
    child: "openLabel",
    action: { event: { name: "opened" } },
  },
  { id: "openLabel", component: "Text", text: "Open" },
  { id: "form", component: "Column", gap: "md", children: ["customer", "colour"] },
  { id: "customer", component: "TextField", label: "Customer", value: { "@path": "/customer" } },
  {
    id: "colour",
    component: "ChoicePicker",
    label: "Colour",
    options: [
      { label: "Red", value: "red" },
      { label: "Green", value: "green" },
    ],
    value: { "@path": "/colour" },
  },
]

const agent: A2UIAgent = {
  start(ctx: AgentContext) {
    window.pushSkin = (value) => ctx.push([msg.data("main", SKIN_POINTER, value)])
    return [msg.surface("main", { components, dataModel: { note: "", customer: "", colour: [] } })]
  },
  onAction: () => [],
}

const root = document.getElementById("root")
if (!root) throw new Error("#root element missing in skins.html")
createRoot(root).render(<A2UIApp connection={inProcessConnection(agent)} />)
