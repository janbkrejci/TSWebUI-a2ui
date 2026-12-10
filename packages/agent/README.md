# @tswebui/agent

The server-side kit for A2UI agents. Its core is isomorphic: sessions, message builders, toasts,
the validation of outgoing messages, `withLanguage`, and the blueprints `shellApp` (an app shell
with pages) and `crudResource` (a list and a form over a data source). The same agent runs in the
browser or on a server. `http/*` is the Node adapter: a Hono app with SSE and POST, uploads and
an address search proxy.

## Install

```sh
npm install @tswebui/agent
```

On a server, also `npm install hono @hono/node-server`.

## Example

```ts
import { shellApp } from "@tswebui/agent/blueprints/shellApp"
import { createAgentApp } from "@tswebui/agent/http/app"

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

// Serve it with @hono/node-server: serve({ fetch: app.fetch, port: 8787 })
export const app = createAgentApp({ agent })
```

In the browser, pass `withLanguage(agent)` from `@tswebui/agent/language` to
`inProcessConnection` of `@tswebui/react` instead.

## Main exports

The package has wildcard exports: import a module by its path.

| Import | What it gives |
|---|---|
| `@tswebui/agent/blueprints/shellApp` | `shellApp`: an agent with an app shell, pages and navigation |
| `@tswebui/agent/blueprints/crudResource` | `crudResource`: a list and a form page over a data source |
| `@tswebui/agent/blueprints/dataSource` | `memorySource`, `restSource` and the `DataSource` interface |
| `@tswebui/agent/msg` | `createSurface`, `updateComponents`, `updateDataModel`, `deleteSurface`, `navigateTo` |
| `@tswebui/agent/language` | `withLanguage`: the client's language for a scenario |
| `@tswebui/agent/toasts` | toast messages |
| `@tswebui/agent/validateOutgoing` | checks each outgoing batch against the catalog in development |
| `@tswebui/agent/http/app` | `createAgentApp`: the Hono app (sessions, SSE, messages, uploads) |

## Documentation

- [Repository and architecture](https://github.com/janbkrejci/TSWebUI-a2ui/blob/main/README.md)
- [Guides](https://github.com/janbkrejci/TSWebUI-a2ui/blob/main/tswebui-docs/README.md)
- [Agent guide](https://github.com/janbkrejci/TSWebUI-a2ui/blob/main/tswebui-docs/guide/agent-guide.md)
- [Install guide](https://github.com/janbkrejci/TSWebUI-a2ui/blob/main/tswebui-docs/guide/install-guide.md)
- [Changelog](https://github.com/janbkrejci/TSWebUI-a2ui/blob/main/packages/CHANGELOG.md)

## License

Apache-2.0. See `LICENSE` and `NOTICE` in the package.
