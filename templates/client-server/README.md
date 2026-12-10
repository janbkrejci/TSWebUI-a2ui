# TSWebUI app (client and server)

`server/` runs the agent (`server/src/agent.ts`) with `createAgentApp` (SSE and POST); it
installs no React. `web/` is the React app with `<A2UIApp>`; Vite proxies `/a2ui` and `/api` to the
server.

```sh
cd server && npm install && npm run dev
cd web && npm install && npm run dev
```

`AGENT_URL` moves the proxy target (default `http://localhost:8787`).
