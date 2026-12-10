# @tswebui/renderer

The A2UI 1.0 rendering engine. `core/` is DOM-free: it applies the agent's messages to surfaces
and their data models, resolves data bindings and function calls, runs the checks and builds the
client's actions. `react` is the thin React adapter that draws a surface with a component
registry. Most apps use [`@tswebui/react`](https://github.com/janbkrejci/TSWebUI-a2ui/blob/main/packages/react/README.md), which wires all of it.

## Install

```sh
npm install @tswebui/renderer react react-dom
```

## Example

```ts
import { TSWEBUI_CATALOG_ID } from "@tswebui/protocol/constants"
import { SurfaceStore } from "@tswebui/renderer/core/surfaceStore"

const store = new SurfaceStore({ supportedCatalogIds: [TSWEBUI_CATALOG_ID] })
store.apply({
  version: "1.0",
  createSurface: { surfaceId: "main", catalogId: TSWEBUI_CATALOG_ID, dataModel: { name: "Ada" } },
})
store.apply({
  version: "1.0",
  updateDataModel: { surfaceId: "main", path: "/name", value: "Grace" },
})
console.log(store.get("main")?.data.get("/name")) // "Grace"
```

## Main exports

| Import | What it gives |
|---|---|
| `@tswebui/renderer/core/surfaceStore` | `SurfaceStore`: surfaces, components and data models from the messages |
| `@tswebui/renderer/core/dataModel` | `DataModel`: a data model with path subscriptions |
| `@tswebui/renderer/core/resolve` | binding and function call resolution |
| `@tswebui/renderer/core/client` | `A2UIClient`: messages in, actions and errors out |
| `@tswebui/renderer/core/*` | the other engine modules (actions, checks, functions, transport) |
| `@tswebui/renderer/react` | `SurfaceView`, `ComponentNode`, `ShellHost`, the registry and hooks |

## Documentation

- [Repository and architecture](https://github.com/janbkrejci/TSWebUI-a2ui/blob/main/README.md)
- [Guides](https://github.com/janbkrejci/TSWebUI-a2ui/blob/main/tswebui-docs/README.md)
- [Architecture](https://github.com/janbkrejci/TSWebUI-a2ui/blob/main/tswebui-docs/plan/architecture.md)
- [Changelog](https://github.com/janbkrejci/TSWebUI-a2ui/blob/main/packages/CHANGELOG.md)

## License

Apache-2.0. See `LICENSE` and `NOTICE` in the package.
