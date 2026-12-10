# @tswebui/protocol

The A2UI 1.0 protocol as TypeScript: message types, constants, JSON Pointer helpers, the
integrity checks and message validation against the official A2UI 1.0 JSON schemas, which the
package carries. It has no React and no DOM, so it runs in the browser and on a server.

## Install

```sh
npm install @tswebui/protocol
```

## Example

```ts
import { PROTOCOL_VERSION, TSWEBUI_CATALOG_ID } from "@tswebui/protocol/constants"
import type { CreateSurfaceMessage } from "@tswebui/protocol/types"
import { createValidator } from "@tswebui/protocol/validate"

const message: CreateSurfaceMessage = {
  version: PROTOCOL_VERSION,
  createSurface: { surfaceId: "main", catalogId: "https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json" },
}

const validator = createValidator()
const result = validator.validateServerMessage(message, message.createSurface.catalogId ?? "")
if (!result.valid) console.error(result.code, result.message)
console.log(TSWEBUI_CATALOG_ID)
```

## Main exports

| Import | What it gives |
|---|---|
| `@tswebui/protocol` | everything below in one entry |
| `@tswebui/protocol/constants` | `PROTOCOL_VERSION`, `BASIC_CATALOG_ID`, `TSWEBUI_CATALOG_ID` |
| `@tswebui/protocol/types` | the message types of both directions (`CreateSurfaceMessage`, `ActionPayload`, …) |
| `@tswebui/protocol/validate` | `createValidator`: server and client messages, batches, single components |
| `@tswebui/protocol/agent` | the `A2UIAgent` and `AgentContext` interfaces an agent implements |
| `@tswebui/protocol/pointer` | JSON Pointer parsing and access |
| `@tswebui/protocol/integrity` | the component tree checks (ids, children, cycles) |
| `@tswebui/protocol/errors` | the error codes and the client error messages |

## Documentation

- [Repository and architecture](https://github.com/janbkrejci/TSWebUI-a2ui/blob/main/README.md)
- [Guides](https://github.com/janbkrejci/TSWebUI-a2ui/blob/main/tswebui-docs/README.md)
- [Changelog](https://github.com/janbkrejci/TSWebUI-a2ui/blob/main/packages/CHANGELOG.md)

## License

Apache-2.0. See `LICENSE` and `NOTICE` in the package. The A2UI schemas and the conformance
suite are copied from the [A2UI project](https://github.com/a2ui-project/a2ui) under the same
licence.
