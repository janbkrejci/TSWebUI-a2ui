# TSWebUI-a2ui

[![npm](https://img.shields.io/npm/v/@tswebui/react)](https://www.npmjs.com/package/@tswebui/react)
[![CI](https://github.com/janbkrejci/TSWebUI-a2ui/actions/workflows/ci.yml/badge.svg)](https://github.com/janbkrejci/TSWebUI-a2ui/actions/workflows/ci.yml)
[![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-blue)](LICENSE)
[![Showcase](https://img.shields.io/badge/showcase-GitHub%20Pages-blue)](https://janbkrejci.github.io/TSWebUI-a2ui/showcase/)

TSWebUI-a2ui is a client and a component catalog for the [A2UI 1.0](https://a2ui.org) protocol.
The agent, in the browser or on a server, sends the whole user interface as A2UI messages. The
client renders it with the TSWebUI components and sends the user's events back. The client
decides nothing: every screen, every form and every reaction comes from the agent.

The catalog has about fifty components: forms with validation, server-mode tables, an app shell
with a sidebar and windows, charts, a kanban board, a calendar, file uploads and more. It is a
superset of the official A2UI basic catalog, so a payload for the basic catalog renders too.

## Architecture

```mermaid
flowchart LR
  subgraph browser[Browser]
    react["@tswebui/react<br/>&lt;A2UIApp&gt;"]
    catalog["@tswebui/catalog<br/>components"]
    renderer["@tswebui/renderer<br/>engine"]
  end
  subgraph shared[Browser or server]
    agent["@tswebui/agent<br/>agent kit"]
    schemas["@tswebui/schemas<br/>component schemas"]
    protocol["@tswebui/protocol<br/>A2UI 1.0"]
  end
  react --> catalog
  react --> renderer
  catalog --> renderer
  catalog --> schemas
  renderer --> protocol
  schemas --> protocol
  agent --> schemas
  agent --> protocol
  agent -. "A2UI messages: in process, or HTTP + SSE" .-> react
  react -. "actions and events" .-> agent
```

An arrow between packages is a dependency. The agent runs in the browser through
`inProcessConnection` (no server at all) or on a server, where `createAgentApp` serves it over
HTTP and Server-Sent Events.

## Packages

| Package | Purpose | Runs in |
|---|---|---|
| [`@tswebui/protocol`](packages/protocol/README.md) | A2UI 1.0 types, constants and message validation against the official schemas | browser and server |
| [`@tswebui/schemas`](packages/schemas/README.md) | component schemas, the catalog build and the validation of agent output | browser and server |
| [`@tswebui/renderer`](packages/renderer/README.md) | the DOM-free rendering engine and its React adapter | browser |
| [`@tswebui/catalog`](packages/catalog/README.md) | the React components, styles, theme, locale and skins | browser |
| [`@tswebui/react`](packages/react/README.md) | the whole frontend as `<A2UIApp>` and `<tswebui-app>` | browser |
| [`@tswebui/agent`](packages/agent/README.md) | sessions, message builders, blueprints and a Hono HTTP adapter | browser and server |

All packages share one version. Install the same version of each.

## Quick start

An app whose agent runs in the browser, with no server:

```sh
npx degit janbkrejci/TSWebUI-a2ui/templates/client-only my-app
cd my-app && npm install && npm run dev
```

An app with the agent on a server (`server/`) and the React client (`web/`):

```sh
npx degit janbkrejci/TSWebUI-a2ui/templates/client-server my-app
cd my-app/server && npm install && npm run dev
cd my-app/web && npm install && npm run dev
```

The templates are in [`templates/client-only`](templates/client-only/) and
[`templates/client-server`](templates/client-server/).

## Links

- Showcase of every component: <https://janbkrejci.github.io/TSWebUI-a2ui/showcase/>
- Catalog id: `https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json`.
  Next to it: [`llms.txt`](https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/llms.txt),
  [`rules.txt`](https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/rules.txt) and
  [`components.md`](https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/components.md)
  for language models.
- Guides (install, agent, skins, development, release): [`tswebui-docs/README.md`](tswebui-docs/README.md)
- Changelog: [`packages/CHANGELOG.md`](packages/CHANGELOG.md)

## License

Apache-2.0, see [`LICENSE`](LICENSE) and [`NOTICE`](NOTICE). Commercial use is allowed. When you
pass the code on, keep both files and mark the files you changed.
