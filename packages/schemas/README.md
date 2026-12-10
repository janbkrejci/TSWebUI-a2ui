# @tswebui/schemas

The data side of the TSWebUI A2UI catalog: one JSON schema per component (built with TypeBox), the
catalog build, the validation of agent messages against the catalog, the table query model and
skins as data. It has no React and no DOM, so an agent on a server can check its own output.

## Install

```sh
npm install @tswebui/schemas
```

## Example

```ts
import { validateSkin } from "@tswebui/schemas/skin/validate"

const result = validateSkin({
  id: "ruda",
  name: "Ruda",
  light: { primary: "#8a2f0d", "primary-foreground": "#ffffff" },
  dark: { primary: "#fdba74", "primary-foreground": "#2a1206" },
})
if (result.ok) console.log(result.skin.name)
else console.error(result.errors.join("\n"))
```

## Main exports

The package has wildcard exports: import a module by its path.

| Import | What it gives |
|---|---|
| `@tswebui/schemas/agent/validateMessages` | `validateAgentMessages`, `createAgentValidationContext`, `formatFindings`: errors and hints for agent output |
| `@tswebui/schemas/discover.node` | the component schemas on a server (reads the package's files) |
| `@tswebui/schemas/build/browser` | `buildCatalog`, `buildRules`, `buildBindingMap`, `createCatalogValidator` under Vite |
| `@tswebui/schemas/skin/validate` | `validateSkin`: checks a skin and names every wrong value |
| `@tswebui/schemas/skin/types` | the `Skin` type |
| `@tswebui/schemas/components/<Name>/schema` | the schema of one component |
| `@tswebui/schemas/table-query/*` | the sort, filter and page model of a server-mode `Table` |

## Documentation

- [Repository and architecture](https://github.com/janbkrejci/TSWebUI-a2ui/blob/main/README.md)
- [Guides](https://github.com/janbkrejci/TSWebUI-a2ui/blob/main/tswebui-docs/README.md)
- [Skin guide](https://github.com/janbkrejci/TSWebUI-a2ui/blob/main/tswebui-docs/guide/skin-guide.md)
- [Changelog](https://github.com/janbkrejci/TSWebUI-a2ui/blob/main/packages/CHANGELOG.md)

## License

Apache-2.0. See `LICENSE` and `NOTICE` in the package.
