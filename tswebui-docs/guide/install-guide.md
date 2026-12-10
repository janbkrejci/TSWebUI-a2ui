# How to use the packages in your app

The `@tswebui/*` packages are public on [npmjs.org](https://www.npmjs.com/org/tswebui). They need no token and no `.npmrc`.

pnpm avoids versions younger than a day. To get a new release at once, add this to `pnpm-workspace.yaml`:

```yaml
minimumReleaseAgeExclude:
  - '@tswebui/*'
```

## Install

| Where | Packages |
|---|---|
| Browser | `npm install --save-exact @tswebui/react react react-dom` |
| Agent, in the browser or on a server | `npm install --save-exact @tswebui/agent` |

All packages have one version. Install the same version of each.

## Write the agent

The agent sends the whole UI. The same file runs in the browser and on a server:

```ts
// src/agent.ts
import { shellApp } from "@tswebui/agent/blueprints/shellApp"

export const agent = shellApp({
  title: { cs: "Moje aplikace", en: "My app" },
  pages: [
    {
      id: "home",
      title: { cs: "Domů", en: "Home" },
      icon: "home",
      content: (lang) => [
        { id: "pageHome", component: "Text", text: lang === "cs" ? "Vítejte" : "Welcome" },
      ],
    },
  ],
})
```

`crudResource` from `@tswebui/agent/blueprints/crudResource` adds a page with a list and a form over your data. `templates/client-only/src/agent.ts` shows it.

## Agent in the browser

The app needs no server:

```tsx
// src/main.tsx
import "@tswebui/react/styles.css"
import { withLanguage } from "@tswebui/agent/language"
import { A2UIApp, inProcessConnection } from "@tswebui/react"
import { createRoot } from "react-dom/client"
import { agent } from "./agent"

const connection = inProcessConnection(withLanguage(agent))
const root = document.getElementById("root")
if (root) createRoot(root).render(<A2UIApp connection={connection} />)
```

The complete app is in `templates/client-only/`.

## Agent on a server

The server installs no React. Add `hono` and `@hono/node-server`:

```ts
// server/src/index.ts
import { serve } from "@hono/node-server"
import { createAgentApp } from "@tswebui/agent/http/app"
import { agent } from "./agent"

serve({ fetch: createAgentApp({ agent }).fetch, port: 8787 })
```

In the browser, `<A2UIApp>` without a `connection` talks to `/a2ui` of its own address:

```tsx
// web/src/main.tsx
import "@tswebui/react/styles.css"
import { A2UIApp } from "@tswebui/react"
import { createRoot } from "react-dom/client"

const root = document.getElementById("root")
if (root) createRoot(root).render(<A2UIApp />)
```

In development, Vite passes these requests to the server:

```ts
// web/vite.config.ts
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

const agent = "http://localhost:8787"
export default defineConfig({
  plugins: [react()],
  server: { proxy: { "/a2ui": agent, "/api": agent } },
})
```

In production, let your web server do the same. The complete app is in `templates/client-server/`.

## Skin

A skin is a JSON object with colours, fonts, shape and a logo:

```tsx
const skin = {
  id: "ruda",
  name: "Ruda",
  light: { primary: "#8a2f0d", "primary-foreground": "#ffffff" },
  dark: { primary: "#fdba74", "primary-foreground": "#2a1206" },
}

<A2UIApp connection={connection} skin={skin} />
```

The agent can send it instead, to the data path `/$skin`. [How to create a skin](skin-guide.md) has every value. `validateSkin`, which checks a skin, is in `@tswebui/schemas`; install that package too when you use it.

## Upgrade

Read "Breaking" in the [changelog](../../packages/CHANGELOG.md), which is also in every package, then raise the version of all packages together.

## Licence

The packages are under the Apache License 2.0. You may use them in commercial and non-commercial apps, change them and pass them on. When you pass them on, keep `LICENSE` and `NOTICE` (both are in every package) and mark the files you changed.
