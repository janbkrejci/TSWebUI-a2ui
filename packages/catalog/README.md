# @tswebui/catalog

The TSWebUI component catalog for A2UI 1.0: about fifty React components (forms, tables, an app
shell with windows, charts, a kanban board, file uploads and more) built on shadcn, Radix and
Tailwind CSS 4, their styles and the runtime for theme, locale and skins. The catalog is a superset of the official A2UI basic catalog.
Most apps use [`@tswebui/react`](https://github.com/janbkrejci/TSWebUI-a2ui/blob/main/packages/react/README.md), which brings the catalog with it.

The catalog id is `https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json`.

## Install

```sh
npm install @tswebui/catalog react react-dom
```

## Example

```ts
import { setSkin } from "@tswebui/catalog/runtime/skin"
import { setThemePreference, subscribeTheme, getTheme } from "@tswebui/catalog/runtime/theme"

subscribeTheme(() => console.log("theme", getTheme()))
setThemePreference("dark")
setSkin({ id: "ruda", name: "Ruda", light: { primary: "#8a2f0d" }, dark: { primary: "#fdba74" } })
```

## Main exports

| Import | What it gives |
|---|---|
| `@tswebui/catalog` | `CATALOG_ID` |
| `@tswebui/catalog/components/<Name>/index` | one component's definition (default export), for a custom registry |
| `@tswebui/catalog/runtime/theme` | light, dark and system theme with a stored preference |
| `@tswebui/catalog/runtime/locale` | the client's language (`cs`, `en`) |
| `@tswebui/catalog/runtime/skin` | the active skin (colours, fonts, shape, logo) at runtime |
| `@tswebui/catalog/styles/*.css` | the design tokens and the global styles |

The catalog snapshot (`catalog.json`, `rules.txt`, `llms.txt`, `components.md`) is served at [`https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/`](https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/llms.txt).

## Documentation

- [Repository and architecture](https://github.com/janbkrejci/TSWebUI-a2ui/blob/main/README.md)
- [Guides](https://github.com/janbkrejci/TSWebUI-a2ui/blob/main/tswebui-docs/README.md)
- [Component inventory](https://github.com/janbkrejci/TSWebUI-a2ui/blob/main/tswebui-docs/plan/catalog.md)
- [Agent guide](https://github.com/janbkrejci/TSWebUI-a2ui/blob/main/tswebui-docs/guide/agent-guide.md)
- [Catalog changelog](https://github.com/janbkrejci/TSWebUI-a2ui/blob/main/packages/catalog/CHANGELOG.md)

## License

Apache-2.0. See `LICENSE` and `NOTICE` in the package.
