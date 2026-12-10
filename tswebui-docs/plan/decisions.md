# TSWebUI-a2ui project decisions

Date: 2026-10-16. Source: discussion with the user after the analysis.

Goal: rewrite the component library of the TSWebUI-shadcn library as an A2UI catalog and build a web client modelled on the Omnibus client, with the complete TSWebUI library.

| Code | Decision |
| --- | --- |
| D1 | Protocol: the official A2UI 1.0 per a2ui.org, and only that. The catalog's JSON Schema, `{"@path"}` bindings, `{"@call"}` calls, `@checks`, the official shape of actions and the client's error messages. The Omnibus dialect is not supported. |
| D2 | Form: atomic components (every widget a separate A2UI component bound to the data model) and a `Form` container (grid layout, tabs, validation, errors, submit). No monolithic TsForm component. |
| D3 | Stack: Vite + React 19 + TypeScript + Tailwind 4 + shadcn (Radix, TanStack Table), pnpm. No Next.js. The renderer architecture (store, per-node bindings, registry, WidgetApi, transport) is taken over from Omnibus. |
| D4 | Backend: a demo server (SSE + POST) with scenarios, a gallery of all components and a catalog JSON Schema usable by an LLM. A live LLM agent is out of scope. |
| D5 | Table: a default client mode (a 1:1 port of TsTable) and in addition a server mode, where the agent receives sorting, filter and page as an action and returns a page of data. |
| D6 | TsFormEditor: left out. |
| D7 | App shell: the agent drives the shell. AppShell, Sidebar, TopBar and Window are A2UI components. Theme and locale stay on the client. **Addendum (migration of Omnibus):** the server may also set the language, but only through the `locale` binding of TopBar (C44): a write of `cs`/`en` to the bound path is applied by the client through the locale store without `localeChangeAction`; a choice in the toggle writes to the binding and fires the action. Without the binding the language stays purely client-side. The theme stays on the client only. **Addendum (skins):** the choice of light or dark mode stays with the user, but the server may set the skin (colours, fonts, shape and logo of both modes) by writing to the reserved data path `/$skin` of any surface. The client validates the value, applies it and deletes it; `"default"` restores the default look. TopBar is not needed for this. |
| D8 | Additional scope: the components from Omnibus that TSWebUI lacks (Kanban, Calendar, Chart, Stepper, Stat, Toaster, FileUpload, Preview), the `image` field from the original TSWebUI, the RÚIAN address autocomplete (component + proxy), Video and AudioPlayer from the basic catalog. |

## Default choices (without explicit discussion, may change)

| Code | Choice |
| --- | --- |
| D9 | Components that exist in the official basic catalog 1.0 keep its names and props (extensions only by adding optional props). A heading is Markdown in `Text.text`; a field's format is checked by `regex` in `@checks`. |
| D10 | Locale cs (default) and en. The library's strings live in the client; the agent sends the content texts. |
| D11 | Values on the wire are plain JSON: date/time as an ISO 8601 string, files as metadata + an upload endpoint of the demo server, option values keep their type (number/bool). |
| D12 | Known TSWebUI bugs (D1, D2, D3, D5 from the analysis) are not ported; they are fixed. The state of TSWebUI-shadcn `origin/main` (#66) is the reference. |
| D13 | The table's XLSX import/export is left out (including the import dialog and the props `showImportButton`, `showExportButton`, `columnsRequiredForImport`, `excludeFromExport`). The table state is not saved to localStorage (no `persistStateKey`). |
| D14 | Publishing through the shadcn registry is out of scope. |

## Additions after the design (2026-10-16)

| Code | Decision |
| --- | --- |
| D15 | localStorage stores only three client preferences: the theme (light/dark/system), the language and the sidebar state, plus the last skin, so that it applies before the first paint. Nothing else. |
| D16 | English formats as `en-GB` (day/month/year, 24h). One date parser for both cs and en. |
| D17 | A datetime on the wire is ISO 8601 with the local offset (`2026-10-16T14:30:00+02:00`). A date without time is `YYYY-MM-DD`, a time `HH:mm[:ss]`. |
| D18 | Keys: Enter in a field submits the form only after the client checks. Escape closes an open popup/dialog, otherwise it sends cancel if the form defines one. Escape never clears a field. |

## Default answers to the open questions of `architecture.md` and `catalog.md`

| Code | Answer |
| --- | --- |
| D19 | We target the official A2UI **1.0**: `specification/v1_0` in a2ui-project/a2ui at commit `36725eee042da90c526f469f94246f96e16fdc35`. The files are vendored in `packages/protocol/schemas/a2ui/v1_0/` and we validate against them. Both sides send `"version": "1.0"` and refuse any other version. Nothing outside the official spec. |
| D20 | Extending the enums of the basic catalog 1.0 (Icon names from lucide, Button variants) is allowed. A payload valid against the basic catalog 1.0 must stay valid. |
| D21 | We implement the functions (`formatString` etc.) ourselves, not through `@a2ui/web_core`. We run the official conformance YAML against them. |
| D22 | catalogId: `https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json`. The catalog is published to the public user site `janbkrejci/janbkrejci.github.io` manually through `pnpm catalog:publish` (the target folder is derived from the URL path, i.e. `TSWebUI-a2ui/catalogs/tswebui/v1/`), not through the project's GitHub Pages. `catalogId` stays unchanged. |
| D23 | `Modal.trigger` and `Button.child` stay required as in the spec. Dialogs opened by the agent go through `Window` with `modal: true`. |
| D24 | Badge, Avatar and Progress from Omnibus are in the catalog. Switch is a separate component. |
| D25 | The latest stable versions of all dependencies from the start, pinned exactly: among others TanStack Table 9 (9.3.1), TypeScript 7 (7.0.2), Vitest 5 (5.0.5). The port from TSWebUI-shadcn (TanStack 8) is rewritten to the v9 API while porting. |
| D26 | The server does not send a surface theme: `createSurface` has no `theme` in A2UI 1.0. Only the client determines the theme (D7). **Addendum (skins):** this holds for the skin too: `createSurface` has no field for it; the skin goes through the data model (`/$skin`). |
| D27 | The upload URL comes only from the client's configuration. The client sends capabilities only when a session is created. |
| D28 | The demo server in the `shell` scenario reacts to a language change by sending the content again. |
| D29 | Slider writes the value while dragging. The FileUpload value is always an array. Calendar writes `month` when it is bound. A server error of a field disappears after the field is edited. Form reset is handled by the agent. |
| D30 | Out of scope for v1: responsive wrapping of Form rows into one column, synchronizing navigation with the browser history, the `now()` function. |
| D31 | Q8 gap on the container. Q11 Ctrl+F6 switches windows. Q13 Select `clearable` optional, off by default. Q20 one live RÚIAN call for fixtures. Q21 Table defaults "everything on" as in TSWebUI. |
| D32 | Q9: the Button's confirmation dialog ports TSWebUI 1:1, including custom buttons and their positions. |
| D33 | Q10: NumberField has no stepping with the up/down arrows and no spinner buttons. |
| D34 | Q19: in all languages a currency is shown by its ISO code (`CZK`, `EUR`), not a symbol. |
| D35 | Q22: a confirmation dialog button that is not `confirm` sends its `action` (if it has one) and closes the dialog. Without `action` it only closes the dialog. |
| D36 | Q24: Button `confirmation.buttons` is optional. A missing or empty array means the default Cancel/Confirm pair (the `common` strings). |
| D37 | Q25: a Form reset with `confirmation` set shows the dialog (TSWebUI skipped it; we consider that a bug). |
| D38 | Q23: the official basic catalog 1.0 has one id, `https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json`. The client reports it in its capabilities beside the TSWebUI catalog. |
| D39 | Building blocks (2026-10-31): the library is distributed in three layers. L1 `@tswebui/react` is the whole frontend as one component `<A2UIApp>` (renderer, catalog, theme, language, ShellHost, toasts, overlay). L2 is the connection of the renderer to the agent (`httpConnection` over SSE + POST, `inProcessConnection` in the same thread). L3 `@tswebui/agent` is an isomorphic prefabricated backend (sessions, messages, toasts, navigation and page hosting) without DOM, React and `node:`. The server adapter (Hono, SSE, uploads, RÚIAN proxy) is separate (`agent/http`). The agent thus runs either in the browser (a fully client-side application) or on the server (client-server). |
| D40 | Packages for consumers outside the monorepo have a build (ESM, `.d.ts`, a precompiled `styles.css`, an optional Tailwind preset). Inside the monorepo they are still consumed as sources. Publishing: first local tarballs (`npm pack`) until the API settles, then the public npm. **Addendum (release):** the packages are published publicly to npmjs.org by CI from the public GitHub repository on a release tag, all six under one version, with provenance, under the Apache-2.0 licence. |
| D41 | Blueprints and the `DataSource` interface are part of L3 and make it possible to replace the UI of an existing application (data through `memorySource` / `restSource`). First wave: `shellApp` (the application frame) and `crudResource` (list, detail, create, delete). `dashboard` and `wizard` later. Customization: theme and texts, blueprint options, a custom page, custom components in an extended catalog. |
| D42 | Applications outside React: the first version contains a custom element `<tswebui-app>` (React in the bundle, no Shadow DOM because of portals, CSS scoped by a prefix or `@layer`). An agent in the browser runs in the same thread for now; a connection through a Web Worker (`workerConnection`) is planned for later. |
| D43 | The L1 interface (A1, 2026-10-31): `<A2UIApp connection base devtools>` and `<tswebui-app endpoint base devtools>` (JS property `connection`). `connection` is an `A2UIConnection`, for now `httpConnection(url)` to the agent's endpoint (sessions under `<url>/sessions`). No props for scenario, title, theme, language and children: the agent determines the content, the user the theme and language in the TopBar, a hidden `h1` takes over the TopBar's title, else the page's `<title>`. Routing through paths: the client owns the paths under `base`, sends `path` (the path under `base`) when a session is created, the client function `navigate(path)` writes the URL through `pushState` and the client sends the action `navigate` with `context.path` to the surface with the AppShell (else the first surface); back and forward send the same action. The agent never rewrites the URL. The demo server has one entry scenario (`createApp({entry})`, default `shell`), the shell maps the path to a page (`/`, `/tutorial-<n>`, `/<scenario>`, `/components/<Name>`), the separate scenario pages outside the shell are gone, the client gallery is at `/gallery`. The upload and RÚIAN addresses are the optional props `uploadUrl` (FileUpload, ImageUpload) and `ruianUrl` (AddressAutocomplete) with a default path relative to the agent's server. This changes D27 in the part "the upload URL comes only from the client's configuration". **Addendum (skins):** `<A2UIApp>` has an optional prop `skin` for applications whose agent sends no skin; `null` is the default look; without the prop the skin does not change. |
