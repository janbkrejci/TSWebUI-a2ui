# @tswebui/react

The whole A2UI frontend as one React component, `<A2UIApp>`, and as the custom element
`<tswebui-app>`. It holds the connection to the agent, the session, path navigation, the app
shell, toasts, the busy overlay and an inspector for development, and renders every surface with
the TSWebUI catalog. The client renders and sends events back; the agent decides everything.

## Install

```sh
npm install @tswebui/react react react-dom
```

## Example

An agent in the browser, without a server. A real agent is usually built with
[`@tswebui/agent`](https://github.com/janbkrejci/TSWebUI-a2ui/blob/main/packages/agent/README.md).

```tsx
import "@tswebui/react/styles.css"
import { type A2UIAgent, A2UIApp, inProcessConnection } from "@tswebui/react"
import { TSWEBUI_CATALOG_ID } from "@tswebui/protocol/constants"
import { createRoot } from "react-dom/client"

const agent: A2UIAgent = {
  start: () => [
    {
      version: "1.0",
      createSurface: {
        surfaceId: "main",
        catalogId: TSWEBUI_CATALOG_ID,
        components: [{ id: "root", component: "Text", text: "# Hello" }],
      },
    },
  ],
  onAction: () => [],
}

const root = document.getElementById("root")
if (root) createRoot(root).render(<A2UIApp connection={inProcessConnection(agent)} />)
```

Without `connection`, `<A2UIApp>` talks over HTTP and SSE to `/a2ui` of its own address, where
an agent server answers.

## Main exports

| Import | What it gives |
|---|---|
| `@tswebui/react` | `A2UIApp`, `inProcessConnection`, `httpConnection`, `defineA2UIElement`, the `A2UIAgent` and `Skin` types |
| `@tswebui/react/styles.css` | the compiled styles of the catalog (Tailwind not needed in the app) |
| `@tswebui/react/element` | registers `<tswebui-app>` for pages without React |
| `@tswebui/react/*` | the parts of the app (session, providers, navigation) for a custom frontend |

## Documentation

- [Repository and architecture](https://github.com/janbkrejci/TSWebUI-a2ui/blob/main/README.md)
- [Guides](https://github.com/janbkrejci/TSWebUI-a2ui/blob/main/tswebui-docs/README.md)
- [Install guide](https://github.com/janbkrejci/TSWebUI-a2ui/blob/main/tswebui-docs/guide/install-guide.md)
- [Skin guide](https://github.com/janbkrejci/TSWebUI-a2ui/blob/main/tswebui-docs/guide/skin-guide.md)
- [Changelog](https://github.com/janbkrejci/TSWebUI-a2ui/blob/main/packages/CHANGELOG.md)

## License

Apache-2.0. See `LICENSE` and `NOTICE` in the package.
