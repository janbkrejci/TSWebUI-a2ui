import { serve } from "@hono/node-server"
import { createAgentApp } from "@tswebui/agent/http/app"
import { agent } from "./agent"

const port = Number(process.env.PORT ?? 8787)
const app = createAgentApp({ agent })

serve({ fetch: app.fetch, port }, (info) => {
  console.log(`agent listening on http://localhost:${info.port}`)
})
