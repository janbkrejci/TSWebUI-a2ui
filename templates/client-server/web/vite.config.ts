import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

const agent = process.env.AGENT_URL ?? "http://localhost:8787"

export default defineConfig({
  plugins: [react()],
  server: { proxy: { "/a2ui": agent, "/api": agent } },
  preview: { proxy: { "/a2ui": agent, "/api": agent } },
})
