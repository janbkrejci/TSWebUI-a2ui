# TSWebUI-a2ui Architecture

Date: 2026-10-16, target protocol A2UI 1.0 (D19). Binding input: [decisions.md](decisions.md) (D1 to D43, final; where this document disagrees, the decision wins). Component inventory and component props: [catalog.md](catalog.md) is the master (one numbered list C01 to C54 in its §3).

Code conventions in this document:

- `AD1..` architecture decisions taken here.
- `F1..` verified spec findings, `C1..` wire contract rules of our catalog, `M00..` milestones, `R1..` risks, `Q1..` questions (answered in `decisions.md`, see 12.2).
- Items marked **UNVERIFIED** were not confirmed against a primary source or by running code.

---

## 0. Summary of architecture decisions

| Code | Decision |
|---|---|
| AD1 | Target the official A2UI 1.0 (`specification/v1_0` at the commit in `schemas/a2ui/SOURCE.md`). Vendor and validate against the 1.0 schemas. Every message carries `"version": "1.0"`, in both directions; another version is refused (D19). Nothing outside the official spec. |
| AD2 | pnpm workspace with 3 packages (`protocol`, `renderer`, `catalog`) and 2 apps (`client`, `server`). The component gallery is a route inside `apps/client`. |
| AD3 | Demo server: Node 22 + Hono 4 + `@hono/node-server`, run with `tsx`. |
| AD4 | Catalog source of truth: TypeBox schemas (`typebox` 1.x) in `packages/catalog`. `catalog.json` is generated, committed and drift-checked in CI. Runtime validation with Ajv 2020 against the vendored official schemas plus our catalog. |
| AD5 | Our catalog is a **superset** of the basic catalog: every valid basic-catalog payload is valid in ours and renders the same. Extensions are optional props and, where needed, additional enum values (D20). |
| AD6 | Component outputs that must persist (selection, query, month, files) live in two-way bound props (C1). On dispatch a component may add the keys documented for it in `catalog.md` (X5, e.g. `{value}`, `{rowKey, row}`); they win over author keys of the same name. Collection actions are evaluated in the item scope (C2). |
| AD7 | Theme and locale are client state, exposed to agents only through catalog functions (`getLocale`, `getTheme`, `setLocale`, `setTheme`) and the `Accept-Language` header. No reserved data paths (no `/$client/*`). |
| AD8 | Surface placement is decided by the root component type: `AppShell` root = app frame, any `Window` component = floating window (portal), anything else = stacked content. |
| AD9 | Renderer is lenient (progressive rendering, placeholders). Strict topology validation (root, cycles, dangling, orphans) lives in `protocol` and is used by the server and the tests. |
| AD10 | Per-component React error boundary that reports `RENDER_ERROR` to the agent. |
| AD11 | Schema-driven prop resolution: a "binding map" generated from the catalog tells the renderer which prop paths are dynamic, actions, checks or child references. No heuristic deep resolution. |

---

## 1. A2UI 1.0 protocol summary (verified)

### 1.1 Sources and versions

- Source: `github.com/a2ui-project/a2ui` at commit `36725eee042da90c526f469f94246f96e16fdc35`, directories `specification/v1_0/` and `catalogs/basic/v1/`. Both are vendored verbatim in `packages/protocol/schemas/a2ui/v1_0/`; `schemas/a2ui/SOURCE.md` records the paths and the SHA-256 of every file. These files are the authority for this section.
- F1. A2UI 1.0 is the target and the only accepted version (D19). Schema `$id`s start with `https://a2ui.org/specification/v1_0/`. The basic catalog's `$id` and `catalogId` are `https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json` (D38). The MIME type of an A2UI payload is `application/a2ui+json`.
- F2. Official TypeScript packages exist: `@a2ui/web_core` and `@a2ui/react`. D3 fixes the Omnibus architecture, so we do not depend on them. They are a reference for function semantics only (D21).

### 1.2 Envelope

Every agent message is a JSON object with exactly two keys: `"version": "1.0"` and one of `createSurface | updateComponents | updateDataModel | deleteSurface | callRendererFunction | agentFunctionResponse` (`agent_to_renderer.json`). `additionalProperties: false` at both levels. The schemas refer to the catalog through the placeholder `catalog.json` (`catalog.json#/$defs/anyComponent`, and `catalog.json#/$defs/anyFunction` via `common_types.json#/$defs/FunctionCall`). A batch is validated by `agent_to_renderer_list.json` (array). `agent_to_renderer_list_wrapper.json` is `{ "messages": [...] }` with `additionalProperties: false`.

The renderer applies `createSurface`, `updateComponents`, `updateDataModel` and `deleteSurface`. It answers `callRendererFunction` and matches `agentFunctionResponse` to the call that waits for it (3.13).

### 1.3 Agent to renderer messages (exact)

```jsonc
{ "version": "1.0", "createSurface": {
    "surfaceId": "string",          // required
    "catalogId": "string",          // optional, the surface's default catalog; an identifier, not necessarily resolvable
    "sendDataModel": false,         // optional, default false
    "components": [ /* minItems 1 */ ],   // optional, the first components
    "dataModel": { },               // optional, the initial data model
    "metadata": { "extensions": { } }     // optional
} }
{ "version": "1.0", "updateComponents": {
    "surfaceId": "string",          // required
    "components": [ /* anyComponent, minItems 1 */ ]   // required
} }
{ "version": "1.0", "updateDataModel": {
    "surfaceId": "string",          // required
    "path": "/json/pointer",        // optional, default "/" (whole model)
    "value": "any"                  // required; null removes the key at path
} }
{ "version": "1.0", "deleteSurface": { "surfaceId": "string" } }
{ "version": "1.0", "callRendererFunction": {
    "functionCallId": "string",     // required
    "callFunction": { "@call": "name", "catalogId": "string", "args": { } },   // required
    "surfaceId": "string"           // optional
} }
{ "version": "1.0", "agentFunctionResponse": { "functionCallId": "string", "value": "any" } }   // or "error": { code, message }
```

Semantics:

- `createSurface` must precede other messages for a surface, unless the agent knows the surface already exists. `surfaceId` and `catalogId` are fixed for the surface lifetime. `createSurface` for an existing id without prior delete is an error (conformance: `IntegrityError "Surface s1 already exists"`). The schema asks for a `surfaceId` unique for the renderer's lifetime; our store refuses only an id that is in use, so a deleted id may be created again. A surface without `catalogId` gets the client's first catalog. Unknown `catalogId` is an error (`CatalogError`).
- `updateComponents` upserts by `id`. A later definition with the same id replaces the whole object (no property merge). Changing `component` recreates the component (conformance `test_update_components_recreate_on_type_change`). Exactly one component must have `id: "root"`. Until it exists, other components are buffered and nothing renders. Children and data may be missing; the client renders placeholders.
- `updateDataModel` has upsert semantics: existing path is replaced, missing path is created (intermediate objects created), `value: null` removes the key. For arrays, removal sets the element to `null` and keeps the length. `path` omitted or `/` replaces the whole model, and `null` there resets it to `{}`.
- `deleteSurface` removes the surface, its components and its data.

### 1.4 Renderer to agent messages (exact, `renderer_to_agent.json`)

Exactly two keys: `version` plus `action`, `callAgentFunction`, `rendererFunctionResponse` or `error`. Our client sends all four (function calls: 3.13).

```jsonc
{ "version": "1.0", "action": {
    "name": "string",               // from action.event.name
    "surfaceId": "string",
    "sourceComponentId": "string",
    "timestamp": "ISO 8601 date-time",
    "context": { },                 // event.context with all bindings resolved, required (may be {})
    "userMessage": "string",        // optional, event.userMessage resolved
    "metadata": { "extensions": { } }   // optional
} }
{ "version": "1.0", "error": {      // oneOf:
    "code": "VALIDATION_FAILED",    // or "UNALLOWED_PARENT", "UNALLOWED_CHILD"
    "surfaceId": "string",
    "path": "/components/0/text",   // JSON pointer into the failing message
    "message": "short description"  // additionalProperties: false
} }
{ "version": "1.0", "error": {      // exactly one of surfaceId and functionCallId
    "code": "ANY_OTHER_CODE", "surfaceId": "string", "message": "string", "...": "additional allowed"
} }
```

Metadata travels outside the message, through the transport:

- `a2uiRendererCapabilities` (`renderer_capabilities.json`): `{ "1.0": { "supportedCatalogIds": [string], "inlineCatalogs"?: [Catalog] } }`.
- `a2uiRendererDataModel` (`renderer_data_model.json`): `{ "version": "1.0", "surfaces": { "<surfaceId>": { ...data model } } }`. Sent with every client message when at least one surface has `sendDataModel: true`. Only those surfaces are included (conformance `test_get_renderer_data_model_filtering`). Passive edits do not trigger requests.
- Agent capabilities (`agent_capabilities.json`): `{ "1.0": { "supportedCatalogIds": [string], "acceptsInlineCatalogs": false } }`.

### 1.5 Component object and composition

- Component = `{ "id": ComponentId, "component": "TypeName", ...props }`. `ComponentCommon` adds the optional `@accessibility: { label?: DynamicString, description?: DynamicString, live?: off|polite|assertive, hidden?: DynamicBoolean }`, `@catalogId: string` and `@metadata: { extensions? }`. The basic catalog adds `weight: number` (flex-grow, only for direct children of Row/Column).
- Keys with a single `@` are reserved for the protocol. A literal key that starts with `@` is escaped by doubling it (`@@name`).
- Component ids and type names are Unicode identifiers (UAX #31): letters, digits and `_`, no hyphen.
- The component envelope in `agent_to_renderer.json` sets `unevaluatedProperties: false`, so unknown props are invalid.
- Single child: `Child` (a `ComponentId`). Lists: `ChildList` = `string[]` or `{ "componentId": ComponentId, "path": "string" }` (template, `additionalProperties: false`; its `path` has no `@`). Catalogs MUST use these `$ref`s so validators can check references.

### 1.6 Data model, paths and scope

- Paths are JSON Pointers (RFC 6901) with `~0`/`~1` escapes. A2UI extension: a path not starting with `/` is relative.
- Root scope: absolute paths resolve from the model root anywhere in the tree.
- Collection scope: a `ChildList` template over `path: "/users"` instantiates `componentId` once per array element. Inside, relative paths resolve against the item (`firstName` -> `/users/0/firstName`). Absolute paths still reach the root. Non-numeric index on an array segment is an error.
- Conformance (`data_context.yaml`) adds: `""` and `"."` resolve to the scope itself, a trailing slash on the scope is normalized, a relative path without scope resolves from root.
- Conformance (`data_model.yaml`): reject leading-zero indices (`/items/01`), non-numeric segments on arrays, writes through primitives, forbidden segments (`__proto__` etc.), excessive indices; sparse writes pad with `null`; normalize trailing slash and empty segments; notifications go to exact path, ancestors and descendants, never to unrelated or prefix siblings (`/a` vs `/ab`), never on same-value rewrites, and not to descendants whose value did not change.
- Undefined values must be tolerated (progressive rendering). String conversion: numbers/booleans standard, null/undefined `""`, objects/arrays JSON-stringified.

### 1.7 Two-way binding

Input components (`TextField`, `CheckBox`, `Slider`, `ChoicePicker`, `DateTimeInput`) write to their bound `value` path immediately on interaction. This is local only. Other components bound to the same path re-render. Data reaches the server only via action context (or `sendDataModel` metadata).

### 1.8 Dynamic values and function calls

```jsonc
"DataBinding":  { "@path": "string" }                       // additionalProperties: false
"FunctionCall": { "@call": "name", "args"?: { "k": DynamicValue }, "catalogId"?: "string" }
"DynamicValue":  string | number | boolean | array | object | DataBinding | FunctionCall   // object: a literal without single-@ keys; no null
"DynamicString": string | DataBinding | FunctionCall
"DynamicNumber": number | DataBinding | FunctionCall
"DynamicBoolean": boolean | DataBinding | FunctionCall      // a ValidationResult counts as its `valid`
"DynamicStringList": string[] | DataBinding | FunctionCall
```

`FunctionCall` is validated against `catalog.json#/$defs/anyFunction` (strict: unknown `@call` fails). The return type of a function is in its catalog definition, never on the wire. The system function `{"@call": "@index", "args"?: {"offset"}}` gives the 0-based index of the item inside a template. Functions re-run when any dynamic argument changes.

### 1.9 Basic catalog functions (exact args)

| Function | args | returnType | Semantics |
|---|---|---|---|
| `required` | `value` (any) | validationResult | not valid for null, undefined, `""`, `[]`. Empty object is valid (conformance). |
| `regex` | `value: DynamicString`, `pattern: string` | validationResult | search in the A2UI regex dialect: a subset of ECMAScript patterns in Unicode mode without flags, at most 256 code points |
| `length` | `value: DynamicString`, `min?: int>=0`, `max?: int>=0` (one required) | validationResult | string length bounds |
| `numeric` | `value: DynamicNumber`, `min?: number`, `max?: number` (one required) | validationResult | not valid if not parseable |
| `email` | `value: DynamicString` | validationResult | `/^[^\s@]+@[^\s@]+\.[^\s@]+$/` |
| `formatString` | `value: DynamicString` | string | `${/abs}`, `${rel}`, `${fn(arg:val)}`, nested `${}`, escape `\${` |
| `formatNumber` | `value: DynamicNumber`, `decimals?: DynamicNumber`, `grouping?: DynamicBoolean` | string | `Intl.NumberFormat`, decimals forces min=max fraction digits |
| `formatCurrency` | `value: DynamicNumber`, `currency: DynamicString` (ISO 4217), `decimals?`, `grouping?` | string | currency style |
| `formatDate` | `value: DynamicValue`, `format: DynamicString` (Unicode TR35) | string | |
| `pluralize` | `value: DynamicNumber`, `zero? one? two? few? many?`, `other` (required) | string | `Intl.PluralRules`, fallback `other` |
| `openUrl` | `url`: string (format uri), DataBinding or FunctionCall | void | `requiresUserActivation`; only `http:`/`https:` after resolving relative URLs, `window.open(url,'_blank','noopener,noreferrer')`, otherwise error |
| `and` / `or` | `values: DynamicBoolean[]` (minItems 2) | boolean | short-circuit |
| `not` | `value: DynamicBoolean` | boolean | |

### 1.10 Checks

```jsonc
"Checkable": { "@checks"?: [ { "condition": DataBinding | FunctionCall, "message"?: "string" } ] }   // CheckRule, additionalProperties: false
"ValidationResult": { "valid": boolean, "code"?: "string", "message"?: "string", "severity"?: "error" | "warning" | "info" }   // severity default "error"
```

Checkable basic components: `Button`, `TextField`, `CheckBox`, `ChoicePicker`, `Slider`, `DateTimeInput`. A condition gives a ValidationResult or a boolean. Where a DynamicBoolean is expected, a ValidationResult counts as its `valid`; any other value is coerced (the strings `"true"`/`"false"`, numbers other than 0 are true, the rest is false). Each failing condition yields its message for display. On `Button`, any failing check disables the button.

### 1.11 Actions

```jsonc
"Action": { "event": { "name": "string", "context"?: { "k": DynamicValue }, "userMessage"?: DynamicString } }   // sent to the agent
        | { "functionCall": FunctionCall }                                       // run locally, never sent
```

Context is resolved at the moment of interaction. Basic `Button.action` is required.

### 1.12 Catalog definition format (`catalog_definition.json`, as in `catalogs/basic/catalog.json`)

```jsonc
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "<catalogId>", "catalogId": "<catalogId>",          // both set to the same URI
  "protocolVersion": "1.0",
  "title": "...", "description": "...",
  "instructions": "Markdown rules for the agent",            // optional
  "components": { "Text": { /* JSON Schema of the props; ComponentCommon comes from the message envelope */ } },
  "functions":  { "required": {
    "type": "object", "returnType": "validationResult",
    "allowedCallers": "rendererOnly",                        // optional: rendererOnly (default) | agentOnly | rendererOrAgent
    "requiresUserActivation": false,                         // optional, default false
    "properties": { "@call": { "const": "required" }, "args": { } }, "required": ["@call", "args"]
  } },
  "$defs": {
    "anyComponent": { "oneOf": [ { "$ref": "#/components/Text" }, ... ], "discriminator": { "propertyName": "component" } },
    "anyFunction":  { "oneOf": [ { "$ref": "#/functions/required" }, ... ] }
  }
}
```

Shared types are referenced relatively (`common_types.json#/$defs/DynamicString`). Other `$defs` are leaf types, never components.

### 1.13 Theme

A2UI 1.0 has no surface theme. The theme is the client's (D7).

### 1.14 Basic catalog components (exact props, `!` = required)

| Component | Props |
|---|---|
| Text | `text!: DynamicString` (simple Markdown, no HTML/images/links; a heading is Markdown `#` to `#####`), `variant: caption\|body` (body) |
| Image | `url!: DynamicString`, `description: DynamicString`, `fit: contain\|cover\|fill\|none\|scaleDown` (fill), `variant: icon\|avatar\|smallFeature\|mediumFeature\|largeFeature\|header` (mediumFeature) |
| Icon | `name!`: one of 59 names (`accountCircle, add, arrowBack, arrowForward, attachFile, calendarToday, call, camera, check, close, delete, download, edit, event, error, fastForward, favorite, favoriteOff, folder, help, home, info, locationOn, lock, lockOpen, mail, menu, moreVert, moreHoriz, notificationsOff, notifications, pause, payment, person, phone, photo, play, print, refresh, rewind, search, send, settings, share, shoppingCart, skipNext, skipPrevious, star, starHalf, starOff, stop, upload, visibility, visibilityOff, volumeDown, volumeMute, volumeOff, volumeUp, warning`) or `{svgPath!: DynamicString}` or DataBinding |
| Video | `url!: DynamicString`, `posterUrl: DynamicString` |
| AudioPlayer | `url!: DynamicString`, `description: DynamicString` |
| Row | `children!: ChildList`, `justify: center\|end\|spaceAround\|spaceBetween\|spaceEvenly\|start\|stretch` (start), `align: start\|center\|end\|stretch` (stretch) |
| Column | same as Row, main axis vertical |
| List | `children!: ChildList`, `direction: vertical\|horizontal` (vertical), `align` (stretch) |
| Card | `child!: Child` |
| Tabs | `tabs!: [{ title!: DynamicString, child!: Child }]` (non-empty). Local `selectedIndex`, default 0 |
| Modal | `trigger!: Child`, `content!: Child`. Opens on trigger interaction, must be closable |
| Divider | `axis: horizontal\|vertical` (horizontal) |
| Button | `child!: Child`, `variant: default\|primary\|borderless` (default), `action!: Action`, `@checks` |
| TextField | `label!: DynamicString`, `value!: DynamicString`, `placeholder: DynamicString`, `variant: longText\|number\|shortText\|obscured` (shortText), `@checks` |
| CheckBox | `label!: DynamicString`, `value!: DynamicBoolean`, `@checks` |
| ChoicePicker | `label: DynamicString`, `variant: multipleSelection\|mutuallyExclusive` (mutuallyExclusive), `options!: [{label!: DynamicString, value!: string}]`, `value!: DynamicStringList`, `displayStyle: checkbox\|chips` (checkbox), `filterable: boolean` (false), `@checks` |
| Slider | `label: DynamicString`, `min: number` (0), `max!: number`, `value!: DynamicNumber`, `steps: integer >= 1`, `@checks` |
| DateTimeInput | `value!: DynamicString` (ISO 8601, `""` when unset), `enableDate: boolean` (false), `enableTime: boolean` (false), `min`/`max`: DynamicString with `format date\|time\|date-time` when literal, `label: DynamicString`, `@checks` |

The implementation guide also prescribes a leaf-margin spacing strategy (containers zero spacing, leaves carry margin), color inheritance (Text/Icon never hardcode color), and outlined transparent Cards.

### 1.15 Spec inconsistencies and gaps found

| Code | Finding | Our handling |
|---|---|---|
| F5 | The spec uses `${now()}` in `formatString` examples, but `now` is not in the basic catalog. | Not supported in v1 (D30). |
| F6 | `YYYY` in a `formatDate` pattern is the TR35 week-year. date-fns throws on `YYYY` unless `useAdditionalWeekYearTokens: true`. | Pass both date-fns "additional tokens" options; a test covers the pattern. |
| F7 | Agents often write a Button with `text` instead of `child`; the schema has no `text` there. | Schema wins. |
| F8 | Inside templates every instance shares the template's `sourceComponentId`. | Agents distinguish instances through relative paths in the context (C2). |
| F11 | The spec gives no renderer-to-agent message for "user closed a surface". | Window `closeAction` (section 7). |
| F12 | The protocol prose calls a check's `message` a fallback for the ValidationResult's own message. The conformance case `test_validation_result_multiple_rules_preserve_order` expects the check's `message` to win. | The conformance case wins (§3.6). |

### 1.16 Omnibus dialect to A2UI 1.0: deltas that affect the port

| Topic | Omnibus | A2UI 1.0 | Port impact |
|---|---|---|---|
| version | stamped by server | `"version": "1.0"` required on every message | protocol types, validation |
| createSurface | `title?`, `catalogId?` | `catalogId?`, `sendDataModel?`, `components?`, `dataModel?`, `metadata?`, no title | store, ShellHost (title comes from components) |
| root | `updateComponents.root` field | fixed id `root` | drop field, buffer until root exists |
| data removal | `value` required | `value` required, `null` removes | `deleteAtPath` in store |
| path default | `""` | `"/"` | normalize both |
| relative paths | every template path is scope-prefixed | only paths without leading `/` are relative | rewrite `absolutePath` |
| action | `{name, context}` flat | `{event:{name, context}}` or `{functionCall}` | rewrite `fireAction` |
| function calls | none | `{"@call", args}` in any Dynamic* | new function registry and evaluator |
| validation | server sends `error` props | `@checks` evaluated on client | new checks engine |
| client error message | none | `error` (validation and generic variant) | new |
| client state | `/$client/*` paths, `@client/*` actions | not in spec | replaced by catalog functions (AD7) |
| catalog | TS interfaces only | JSON Schema catalog | new `catalog` package |
| basic component props | Button `label`, Card `title`, TextField `type` ... | Button `child`, Card `child`, TextField `variant` | the 16 shared names are reimplemented to the spec props |
| extra action context | `api.fire(extraContext)` merges keys | context is what the agent declared | C1/C2 |
| transport | SSE + POST, no reconnect | transport-agnostic | add handshake, reconnect, metadata |

---

## 2. Repository layout

### 2.1 Tree

```
TSWebUI-a2ui/
  package.json                 # private root, scripts verify/e2e/catalog:check, packageManager pnpm@11.1.3
  pnpm-workspace.yaml          # packages/*, apps/*
  biome.json                   # lint + format, import restrictions per package
  tsconfig.base.json           # strict, ES2022, moduleResolution bundler, jsx react-jsx
  vitest.config.ts             # Vitest 5 `test.projects` (section 10)
  playwright.config.ts
  .github/workflows/ci.yml
  packages/
    protocol/                  # @tswebui/protocol  (no React, no DOM)
      schemas/a2ui/v1_0/       # vendored official 1.0 files, verbatim; ../SOURCE.md holds the commit and hashes
        json/*.json            # agent_to_renderer, renderer_to_agent, common_types, catalog_definition, *_capabilities ...
        catalogs/basic/catalog.json, examples/*.json
        test/cases/*.json      # official schema test cases
      conformance/core/*.yaml  # vendored conformance files (selection in 10.3)
      conformance/skip/<action>.json  # skipped cases with a reason, one file per action; files.json: whole files
      src/types.ts             # TS types of envelopes, Dynamic*, FunctionCall, Action, ChildList, CheckRule
      src/pointer.ts           # RFC 6901 parse/get/set/delete, relative resolution
      src/validate.ts          # Ajv2020 factory: createValidator({ catalogs }) -> validateServer/validateClient
      src/integrity.ts         # strict topology checker (root, cycles, dangling, orphans)
      src/errors.ts            # error codes, ajv error -> VALIDATION_FAILED {path,message}
    renderer/                  # @tswebui/renderer
      src/core/                # no React import (biome noRestrictedImports)
        store.ts  surface.ts  resolve.ts  functions/ (registry.ts, basic/*.ts, formatString parser)
        checks.ts  actions.ts  client.ts  transport/ (sse.ts, local.ts)  bindingMap.ts  log.ts
      src/react/
        SurfaceView.tsx ComponentNode.tsx ErrorBoundary.tsx registry.ts hooks.ts
        validation/ (FormContext, field registry)  ShellHost.tsx (placement only, no styling)
    catalog/                   # @tswebui/catalog
      src/schema/common.ts     # TypeBox refs to common_types, shared enums (IconName, Tone), componentSchema()
      src/components/<Name>/   # one folder per component, discovered by directory (no shared index edits):
                               #   schema.ts, <Name>.tsx, index.ts, <Name>.test.tsx, examples/{minimal,full}.json
      src/functions/           # custom functions (getLocale, getTheme, setLocale, setTheme, navigate)
      src/runtime/             # theme store, locale store, Intl helpers, upload service, ruian client
      src/runtime/strings/     # library strings, one file per namespace holding cs and en
      src/ui/                  # shadcn primitives (new-york, copied from TSWebUI-shadcn src/components/ui)
      src/table-query/         # pure TsTable filters/sort/page (also used by the server)
      src/build/               # buildCatalog(), buildBindingMap(), buildRules() (in memory, deterministic)
      scripts/build-catalog.ts # writes catalogs/tswebui/v1/{catalog.json, rules.txt, examples/}
      catalogs/tswebui/v1/     # committed snapshot, created and drift-checked from M11 on (4.3)
    react/                     # @tswebui/react (D39 L1): <A2UIApp>, AppProviders/SessionProviders,
                               #   session (SSE handshake), renderer config, busy overlay, network toast, badge
    agent/                     # @tswebui/agent (D39 L3): isomorphic core (msg, session, toasts, host,
                               #   validateOutgoing, withLanguage, blueprints/) + http/ (Hono app, SSE, uploads, ruian, catalog)
  apps/
    client/                    # @tswebui/client (Vite SPA)
      index.html               # pre-paint theme script
      src/main.tsx App.tsx (route + <A2UIApp>) boot/ (env config, hash route) inspector/ gallery/
    server/                    # @tswebui/server (Hono)
      src/index.ts app.ts (createApp on createAgentApp) scenarios/*/
  e2e/                         # Playwright specs
  tswebui-docs/                # guides and these design documents
```

### 2.2 Boundary justification

| Package | Why it is separate |
|---|---|
| `protocol` | Shared by renderer, server and tests. Pure TS, runs in Node and browser. Holds the vendored official schemas so conformance tests have one home. No dependency on our catalog. |
| `renderer` | Protocol engine independent of any component set. `core/` is DOM-free and unit-testable in Node. `react/` is the thin React adapter. Mirrors the Omnibus renderer split so the port is file-by-file. |
| `catalog` | Components, their schemas, examples, library strings and the generated catalog JSON. Only this package changes when a component is added, so component work stays isolated. Depends on `renderer` and `protocol`. |
| `react` | The whole frontend as one component, `<A2UIApp connection base devtools>` (D39 L1, D43), plus the custom element `<tswebui-app>` (D42): connections (`httpConnection`, `inProcessConnection` for an `A2UIAgent` in the page), providers, session handshake, path navigation, ShellHost wiring, busy overlay, network toast, connection badge, the lazily loaded inspector. Reusable by any React app. Depends on `catalog`, `renderer` and `protocol`. |
| `agent` | The backend kit (D39 L3): session store, message builders, toasts, page hosting, outgoing validation, `withLanguage` (a scenario as a plain `A2UIAgent`) and the blueprints `shellApp` and `crudResource` with `DataSource` (§3.12). The core outside `http/` imports no `node:`, React or HTTP module (a purity test checks this), so an agent runs on the server and in the page. `http/` is the Node adapter: `createAgentApp` (Hono, SSE + POST, health, catalog), uploads and the RÚIAN proxy. Depends on `protocol` and `catalog`. |
| `apps/client` | Demo composition root: env config, `<A2UIApp devtools>` on the demo agent, the `/gallery` route. Not reusable. |
| `apps/server` | Demo agent: the scenarios and `createApp`, which runs the entry scenario on `createAgentApp`. Depends on `agent`, `protocol` and `catalog/table-query`. Never imports React. |

The gallery stays inside `apps/client` (route `/gallery`) because it needs the same bootstrap, uses an in-memory `LocalSession` (no server), and Playwright can test it without the server. A separate app would duplicate the bootstrap.

Workspace packages are consumed as TypeScript source, no build step. Exports: protocol `"."` and `"./*": "./src/*.ts"`; renderer `"."`, `"./react"`, `"./react/testing"`, `"./core/*": "./src/core/*.ts"`; catalog `"."`, `"./*": "./src/*.ts"`, `"./*.css": "./src/*.css"`; react `"."`, `"./*": "./src/*.ts"`; agent `"./*": "./src/*.ts"`. Wildcards let parallel tasks add modules without editing a shared `index.ts`. Vite and `tsx` compile on the fly. `tsc -b` with project references typechecks everything.

Consumers outside the monorepo get built packages (D40), made by `scripts/kit/`:

1. `pnpm kit:build` runs `tsc -b`, then builds `protocol`, `renderer`, `catalog`, `react` and `agent` with Vite library mode into `dist/js` (ESM, one module per source module, every bare import external, so the wildcard exports keep working). Tests, test helpers, conformance runners and internal components do not ship. The declarations are the `tsc -b` output in `dist/types`, with `.ts` specifiers rewritten to `.js`. The catalog also gets its examples as JSON files (read by `discover.node`/`examples.node`, which look for `schema.js` in the built package) and `dist/css` with the source stylesheets. `react` also gets `dist/styles.css` (Tailwind compiled over the catalog, renderer and react sources, entry `src/styles.css`) and `dist/element/tswebui-app.js` (the custom element with React bundled in, entry `src/standalone.ts`, D42).
2. `pnpm kit:pack` stages each package with a publishable manifest (exports into `dist`, `workspace:*` replaced by the kit version, React as a peer dependency) and writes tarballs to `dist-kit/`. The source manifests stay unchanged.
3. `pnpm kit:create <client-only|client-server> <dir>` copies a template from `templates/` and points every `@tswebui/*` dependency at the tarballs (`file:` dependencies plus npm `overrides`). `client-only` runs the agent in the page (`inProcessConnection`). `client-server` has `server/` (`createAgentApp` on `@hono/node-server`) and `web/` (`<A2UIApp>` with a Vite proxy). With `--registry <url>` the app installs the published packages instead.
4. `pnpm kit:rehearse` publishes the tarballs to a local registry, installs both templates from it, builds them and opens them in a browser.
5. `pnpm kit:publish kit-v<version>` publishes the tarballs and skips a version that exists. The release workflow runs steps 1, 2, 4 and 5 on a release tag ([release guide](../guide/release-guide.md)).


### 2.3 Server runtime (AD3)

Node 22 + Hono 4.13 + `@hono/node-server` 2.1, started with `tsx watch`.

- One runtime for everything. Vitest, Playwright and pnpm already run on Node (TSWebUI-shadcn toolchain, D3). Omnibus used Bun, which would add a second runtime and `bun:test`.
- Hono has `streamSSE`, typed routes and `app.request()` for in-process tests without opening ports.
- Bun stays possible later because Hono is runtime-neutral.

### 2.4 Pinned versions (D25)

Policy (D25): the latest stable release of every dependency from the start, pinned exactly (no `^`, `~`, `latest`, no prereleases). Versions below were read from the npm registry on 2026-10-16. The foundations milestone re-read them (`npm view <pkg> version`) and took a newer stable patch or minor if one existed. The majors are fixed by D25: TanStack Table 9, TypeScript 7, Vitest 5.

- Runtime and tools: Node 22.x (local 22.23.1; Vitest 5 needs `^22.12`, jsdom 30 needs `^22.22.2`), pnpm 12.14.0 via corepack (pnpm is not on PATH locally), TypeScript 7.0.2, `tsx` 4.23.15, Biome 2.5.15.
- UI: React 19.3.1 + react-dom 19.3.1, Vite 8.3.4, `@vitejs/plugin-react` 6.1.2, Tailwind 4.3.3 with `@tailwindcss/vite`, `radix-ui` 1.8.1, `@tanstack/react-table` 9.3.1, react-day-picker 10.0.2, date-fns 4.4.0, cmdk 1.1.1, lucide-react 1.58.0, sonner 2.0.8, react-markdown 10.1.0 + remark-gfm 4.0.1, react-rnd 10.5.3, react-syntax-highlighter 16.1.2, `@fontsource-variable/geist` and `geist-mono`, `@tailwindcss/typography`, `tw-animate-css`, class-variance-authority, clsx, tailwind-merge (each at its latest stable).
- Protocol and server: Hono 4.13.13 + `@hono/node-server` 2.1.5, `typebox` 1.4.0, Ajv 8.20.0 + ajv-formats 3.0.1, `yaml` 2.9.1 (conformance loader), `fast-xml-parser` 5.11.2 (RÚIAN proxy).
- Tests: Vitest 5.0.5 + `@vitest/coverage-v8` 5.0.5, jsdom 30.1.3, `@testing-library/react` 16.3.3, `@testing-library/dom` 10.4.2, `@testing-library/user-event` 14.6.8, `@testing-library/jest-dom` 7.0.1, `vitest-axe` 0.1.0, `@playwright/test` 1.64.1.

Compatibility that M00 must prove before later tasks start (all **UNVERIFIED** until the foundations milestone ran):

- TypeScript 7 runs `tsc -b` over project references with `composite: true`. No tool in the chain may import the `typescript` JavaScript API (TypeScript 7 is the native compiler); Vite, `tsx` and Vitest transpile without it.
- Vitest 5 `test.projects` (section 10.1) and coverage v8.
- `vitest-axe` 0.1.0 is the last stable release (peer `vitest >=0.16`, 1.0 exists only as a prerelease). If its matcher does not work with Vitest 5 `expect.extend`, the foundations milestone writes a local `toHaveNoViolations` matcher over `axe-core` (exact pin) instead.
- `@testing-library/jest-dom` 7 (`/vitest` entry) and Testing Library 16 with React 19.3 and Vitest 5.

TanStack Table: TSWebUI-shadcn uses v8 (`useReactTable`, `get*RowModel`). The port rewrites that code to the v9 API during the port (D25, R11, catalog.md C36). No `xlsx` (D13). All runtime dependencies are added once in M00/M04 so later tasks do not touch `package.json` or `pnpm-lock.yaml`.

---

## 3. Renderer design

### 3.1 File-by-file port from Omnibus (paths relative to the Omnibus application)

| Omnibus file | New file | Reuse | Changes |
|---|---|---|---|
| `shared/protocol/types.ts` | `protocol/src/types.ts` | concepts only | rewrite to the 1.0 shapes (1.3 to 1.11) |
| `client/src/renderer/store.ts` | `protocol/src/pointer.ts`, `renderer/src/core/store.ts`, `surface.ts` | `parsePointer`, `getAtPath`, `setAtPath` (copy-on-write), `Surface` subscription maps, `SurfaceStore` list/order/subscribe | add `deleteAtPath`, conformance pointer rules (1.6), `/` root, value removal, `createSurface` duplicate and unknown-surface errors, `catalogId/sendDataModel/metadata` on Surface, drop `root` field and `title`, buffer until `root`, change-aware notification (notify a subscriber only if the value at its path changed, using `sameJson` from `touch.ts`) |
| `client/src/renderer/bindings.ts` | `core/resolve.ts` | `resolveDeep` shape, `collectPaths` idea | A2UI relative/absolute resolution, FunctionCall evaluation, schema-driven resolution via binding map (AD11) instead of `isActionDef` heuristics |
| `client/src/renderer/registry.ts` | `react/registry.ts` | `register/getWidget/registeredWidgets`, `WidgetApi` shape | new API (3.3), typed `defineComponent` |
| `client/src/renderer/Renderer.tsx` | `react/SurfaceView.tsx`, `ComponentNode.tsx` | per-node subscription to own def and bound paths, `renderChildren` for arrays and templates | error boundary, cycle guard, `visible` common prop (catalog X3), function dependency subscriptions, checks, scope-aware `renderChild`, drop `/$client` and `touch` |
| `client/src/renderer/client.ts` | `core/client.ts` | `A2UIClient`, `SessionLike`, traffic log (`LogEntry`), pending counter, `init()` idempotency, stream consumption | message validation, error reporting, serial action queue with coalescing, metadata (data model, capabilities), version stamping |
| `client/src/transport/remote.ts` | `core/transport/sse.ts` | `BatchChannel`, "never throw at the renderer" rule | session handshake, reconnect with `Last-Event-ID`, new endpoints, metadata in POST body |
| vendor mock session (`vendor/a2ui-claude`) concept | `core/transport/local.ts` | in-memory `SessionLike` | used by gallery and DOM tests |
| `client/src/renderer/clientState.ts` | removed | `saveFile` moves to `catalog/runtime/download.ts` | `/$client/*` and `@client/*` replaced by catalog functions |
| `client/src/renderer/theme.ts` | `catalog/src/runtime/theme.ts` | `createThemeStore(env)` verbatim logic, tests | apply `.dark` class plus `color-scheme` on `<html>` (shadcn), storage key `tswebui-a2ui:theme` |
| `client/src/renderer/locale.ts` | `catalog/src/runtime/locale.ts` | store and `useLocale` | merged with TSWebUI locale context, tags `cs-CZ`/`en-GB` (D16) |
| `client/src/renderer/format.ts` | `catalog/src/runtime/format.ts` | `formatNumberInput`, `parseNumberInput`, cached Intl formatters | used by NumberField and basic format functions |
| `client/src/renderer/touch.ts` | `core/json.ts` | `sameJson` only | `touch` prop dropped |
| `client/src/renderer/route.ts`, `styles/app.css` | dropped | | dead code |
| `client/src/inspector/{Inspector.tsx,hotkey.ts}` | `apps/client/src/inspector/` | logic, hotkey Ctrl Shift Ctrl Shift (600 ms); open state is not persisted (D15) | Tailwind styling, filter "Errors", show validation failures and outgoing `error` messages |
| `client/src/catalog/{kanbanModel,calendarModel,dndModel}.ts` + tests | `catalog/src/components/{Kanban,Calendar}/model.ts` | verbatim | |
| `server/src/session.ts`, SSE part of `server/src/index.ts`, `server/src/msg.ts` | `packages/agent/src/{session,http/sse,msg}.ts` | Session queue (max 256), attach closes previous stream, heartbeat | Hono, 1.0 message builders, seq ids for replay |
| `client/test/{remote,theme,hotkey,locale,kanban,calendar,dnd}.test.ts` | ported to Vitest next to the moved code | | `bun:test` -> `vitest` |

### 3.2 Core data flow

```
transport batch (AgentToRendererMessage[])
  -> client.applyBatch: for each message, in order
       0. callRendererFunction / agentFunctionResponse -> run or settle in its place (3.13), no Ajv
       1. another version -> error VALIDATION_FAILED at /version
          Ajv validate against agent_to_renderer + catalog of the target surface
          (createSurface: by its catalogId; others: by the surface's catalogId; unknown surface -> error)
          then the composition constraints on the merged components (allowedParents, allowedChildren)
       2. invalid -> do not apply, send error VALIDATION_FAILED {surfaceId, path, message}
          (UNALLOWED_PARENT or UNALLOWED_CHILD for a constraint), log
       3. store.apply(message) (atomic per message)
       4. log entry
  -> subscribers (React nodes) re-render
```

Validation runs per message, so one bad message does not drop the batch (conformance `test_update_components_atomic_validation_rollback` is per message). Each surface has a validator selected by `catalogId`: the official basic catalog (strict basic props) or ours.

### 3.3 WidgetApi

```ts
interface WidgetApi {
  surfaceId: string
  componentId: string
  scope: string                                   // '' or absolute item path, e.g. '/orders/rows/3'
  isBound(prop: string): boolean                  // prop is a DataBinding (writes will land)
  write(prop: string, value: JsonValue | undefined): void   // two-way, local; undefined removes; no-op when literal
  dispatch(action: Action | undefined, opts?: { scope?: string; coalesceKey?: string; context?: Record<string, JsonValue>; metadata?: Metadata }): Promise<void>  // opts.context = component keys (catalog X5), win on conflict; opts.metadata = action.metadata
  renderChild(id: ComponentId, opts?: { scope?: string; key?: string }): ReactNode
  renderChildren(list: ChildList | undefined): ReactNode[]
  validation: { errors: string[]; valid: boolean; visible: boolean; touch(): void }
  resolve<T = JsonValue>(value: unknown, scope?: string): T  // for nested dynamic values outside the binding map
  data(path: string): JsonValue | undefined       // scoped read, escape hatch
}
interface WidgetProps<P> { def: ComponentDef; props: ResolvedProps<P>; api: WidgetApi; children?: ReactNode }
```

`dispatch` returns a promise that settles after the server answer is applied (Omnibus behaviour, needed by Kanban and Table loading).

Outside `WidgetApi` the React adapter exports `useA2UIClient()`, `usePendingActions()` and `useConnectionState()` (client context). The Form registry (RF4) exposes `notifyCommit`, which inputs call through `useField().commit(value)` so the Form can fire its `changeAction`.

### 3.4 Prop resolution (AD11)

- `buildBindingMap()` walks each TypeBox schema in memory (used by the catalog build and tests; the client reads the committed `binding-map.json` of the M11 snapshot): per component a list of prop paths with kind `dynamic | action | checks | childId | childList | literal`. Array items are expressed with `*` (`options.*.label`).
- `ComponentNode` resolves only `dynamic` paths. Each dynamic value is a literal, a DataBinding (resolved with the node scope) or a FunctionCall (evaluated with resolved args).
- Subscriptions: union of resolved data paths from bindings and from FunctionCall args, plus client-store dependencies declared by functions (`deps: ['locale']` for `formatNumber`, `getLocale`, ...).
- When the store receives a component, `core/dialect.ts` turns the wire keys `@checks` and `@accessibility` into the internal props `checks` and `accessibility`, which the binding map and the widgets read.
- `action` props stay raw and are resolved at dispatch. `checks` go to the checks engine. `childId`/`childList` go to rendering.

### 3.5 Function registry

```ts
interface A2uiFunction {
  name: string
  returnType: 'string'|'number'|'boolean'|'array'|'object'|'any'|'validationResult'|'void'
  deps?: Array<'locale' | 'theme' | 'time' | 'timeZone' | 'agent'>
  allowedCallers?: 'rendererOnly' | 'agentOnly' | 'rendererOrAgent'   // default rendererOnly
  requiresUserActivation?: boolean   // runs only inside a user's action
  argNames?: string[]      // declared arguments; an agent's call with another one is refused
  lazyArgs?: string[]      // arguments passed unresolved (and/or short-circuit)
  booleanArgs?: string[]   // DynamicBoolean arguments, coerced before the function runs (1.10)
  execute(args: Record<string, JsonValue | undefined>, ctx: ExecuteContext): JsonValue | undefined   // ctx: locale, surface, scope, resolve() ...
}
```

- `core/functions/basic/*`: the 14 basic functions (1.9). `formatString` has its own parser (`parseTemplate`) matching `conformance/core/expressions.yaml` and evaluates nested parts through the same evaluator.
- `catalog/src/functions/*`: `getLocale` (string, e.g. `"cs-CZ"`), `getTheme` (string `"light"|"dark"`, effective theme), `setLocale({locale})` void, `setTheme({preference: "light"|"dark"|"system"})` void, `getTimeZone` (string, IANA), `setTimeZone({timeZone})` void, `navigate({path})` void (D43, §3.10 point 7), `download` and `focus` void (catalog X1).
- The caller and the user activation are checked before the arguments are resolved. A refused function in a binding, a check or an action gives no value and reports `FUNCTION_ERROR`. `openUrl` requires user activation, so it runs from an action and never from a binding.
- A function the registry does not have is an agent function (3.13). Without a connection to the agent its value is `undefined` and `FUNCTION_ERROR` is reported once.
- `openUrl` with a non-http(s) scheme: abort, report `FUNCTION_ERROR`.

### 3.6 Checks engine

- For each Checkable component the node evaluates the `condition` of every rule in `@checks` reactively (same dependency tracking as props). Failed messages, in order, form `api.validation.errors`.
- A check resolves to a ValidationResult (a boolean is coerced to one). A field shows the rule's `message`, else the result's `message`, else L-`form.invalidValue`; results of severity `warning` and `info` are shown after blur or a submit attempt when no error is shown and never block (`checkRuleFailure`, `WidgetValidation.results`).
- A rule that waits for an agent function does not fail. When the call fails, the rule fails with its `message`, else the error's.
- Visibility: errors show after the field is blurred once or after a submit attempt in the enclosing `Form` (Form `validationMode: "touched"` default, or `"submit"`; catalog §5.4). Outside a Form: after the first blur.
- Server errors: inputs have an optional `error: DynamicString`, and the Form has an `errors` map (catalog §5.6). A server error is always visible and disappears after the user edits the field, until the error value changes again (D29).
- `Button`: any failing check disables it. The failing messages appear in a tooltip and as `aria-describedby` text.
- `Form` registry (catalog RF4, §5.1): inputs register `{componentId, scope, valid, tabIndex}` through React context, so `Form` knows overall validity and which tab contains errors.

### 3.7 Action dispatch

1. `action.functionCall`: resolve args, run locally with user activation, log as `local`. Never sent, except for an agent function (3.13). An action that needs the agent's answer waits for it before it continues.
2. `action.event`: resolve `context` at interaction time with the node scope (or `opts.scope` for item actions, C2). A value that is a DataBinding or a FunctionCall is resolved, any other value is copied as a literal, so plain keys `path` and `call` stay data (conformance `test_action_event_context_literal_keys_path_and_call`).
3. Build `{version: "1.0", action: {name, surfaceId, sourceComponentId, timestamp: new Date().toISOString(), context}}`, with `userMessage` when the event has one and `metadata` when `dispatch` got it. An event without a name, a `userMessage` that does not resolve to a string (a missing value is no message) and a metadata extension key that is no identifier are refused: nothing is sent but the error `INVALID_ACTION`.
4. Enqueue in the client's serial action queue. One action is in flight at a time per session, so responses apply in order. A queued (not yet sent) entry with the same `coalesceKey` is replaced (Table query typing, Slider).
5. Metadata: if any surface has `sendDataModel: true`, attach `a2uiRendererDataModel` with those surfaces only.
6. Pending counter drives the full-page busy overlay (spinner, shown after 300 ms) and `loading` states.

### 3.8 Surface management

- `SurfaceStore` keeps surfaces in creation order. `ShellHost` (in `renderer/react`) classifies each surface once its `root` exists: root `component === "AppShell"` -> shell (the most recently created one wins), otherwise content. Window components portal into the window layer wherever they appear (section 7).
- `deleteSurface` unmounts. A deleted shell returns the client to plain stacked mode.

### 3.9 Error boundary and integrity at render time

- `ComponentNode` wraps each widget in `ErrorBoundary` keyed by the def version. Fallback: compact localized chip `⚠ <Component> #id`. Reported once per (surface, componentId, error message) as `{code: "RENDER_ERROR", surfaceId, message, componentId}`.
- Missing child id: placeholder skeleton (progressive), no error.
- Cycle: `ComponentNode` carries the ancestor id set. A repeated id renders the chip and reports `CYCLE_DETECTED` once.
- Generic error codes we send: `INVALID_MESSAGE` (not JSON, no known envelope key), `SURFACE_NOT_FOUND`, `SURFACE_EXISTS`, `CATALOG_NOT_SUPPORTED`, `CATALOG_NOT_FOUND`, `RENDER_ERROR`, `CYCLE_DETECTED`, `FUNCTION_ERROR`, `INVALID_ACTION` (3.7), `INVALID_FUNCTION_CALL`, `EXECUTION_ERROR`, `EXPRESSION_ERROR` (a failed agent function, with its `functionCallId` when the call was sent). Identical errors are de-duplicated for 5 s.
- Ajv errors map to `VALIDATION_FAILED.path` as a JSON pointer inside the message payload (`/updateComponents/components/3/text`), using the deepest error of the best-matching `oneOf` branch (the branch whose `component` const matches).
- Composition (`protocol/composition.ts`): a catalog component's `allowedParents` and `allowedChildren` are checked where messages are validated, by the same function in the client, in `validateOutgoing` and in `a2ui:validate`. A violation is `UNALLOWED_PARENT` or `UNALLOWED_CHILD`, with a `path` like `VALIDATION_FAILED`. The production client validates nothing, so it does not check it either.

### 3.10 Transport and reconnect

Client side of section 3.11 endpoints. The paths below assume the default endpoint `/a2ui` of `httpConnection(url)`; sessions live under `<url>/sessions` (D43).

1. `POST /a2ui/sessions` (the only request that carries capabilities, D27) with `{ path?, metadata: { a2uiRendererCapabilities: { "1.0": { supportedCatalogIds: [BASIC_ID, TSWEBUI_ID] } } } }`, header `Accept-Language`. `path` is the client path below the app's `base`, starting with `/` (D43). The server runs its entry scenario (`createApp({entry})`, default `shell`) and passes `path` as `ctx.path`. Response `201 { sessionId }`.
2. `EventSource('/a2ui/sessions/<id>/stream')`. Each SSE event: `id: <seq>`, `event: a2ui`, `data: <AgentToRendererMessage[] JSON>`. Server sends `retry: 2000` and `: heartbeat` every 15 s.
3. Browser auto-reconnect sends `Last-Event-ID`. The server replays batches after that seq from the session buffer (256 batches).
4. If the server answers 404 (unknown session, e.g. restart) or the replay gap is too large (server sends `event: reset`), the client clears the store, creates a new session and backs off exponentially 1 s to 30 s; the old session is deleted.
5. Connection state `connecting | online | reconnecting | offline` is exposed by the client and shown by the status indicator (TopBar slot or floating badge in plain mode).
6. POST `/a2ui/sessions/<id>/messages` body `{ messages: [RendererToAgentMessage], metadata?: { a2uiRendererDataModel?: ... } }`, header `Accept-Language`. Response `200 AgentToRendererMessage[]`. Network failure resolves to `[]`, logs, and shows a toast. It never throws into widgets. Function calls and their answers use the same POST but skip the action queue and the pending counter, so the agent can call the renderer while it handles an action.
7. Navigation (D43): the client owns the URL below `base`. The client function `navigate(path)` pushes a history entry; that and every back or forward step send the action `navigate` with `context: { path }` to the AppShell surface (else the first surface with a root) from its `root` component. The agent renders the page and never changes the URL. A recreated session sends the current path again.
8. In-process agent (D39 L2): `inProcessConnection(agent)` drives an `A2UIAgent` (`@tswebui/protocol/agent`: `start`, `onAction`, `onError?`, `onFunction?` with an `AgentContext` of session id, path, locale, capabilities, data model, push, `callRenderer`, session timers and an abort signal) in the page, in the same thread. Messages are copied with `structuredClone`; the connection goes online after `start` (offline when it throws); there is no reconnect. The demo server's scenarios implement the same contract (`ScenarioContext` narrows `locale` to `cs | en`). A Web Worker connection comes later (D42).
9. Wire session (`@tswebui/agent/wire`): the server transport without framework or Scenario. `WireSession<B>` numbers pushed batches (`seq` from 1) in a buffer of `MAX_BUFFERED_BATCHES` (256). `replay(lastEventId)` returns the batches after that seq, or `"reset"` when the id is not a number, is newer than `seq`, or falls before the buffer. `attach(sink, lastEventId)` keeps one live sink (a new attach closes the previous one, a reset attach changes nothing) and replays synchronously. The pure functions `sseRetryFrame`, `sseBatchFrame`, `sseResetFrame` and `sseHeartbeatFrame` return the frame text (`retry: 2000`, `event: a2ui` + `id: <seq>`, `event: reset`, `: heartbeat`). The demo server's `Session` and `streamSession` use it; a host with its own HTTP stack and auth, such as Omnibus on Bun, can use it as well.
10. Session lifetime (G13). The server drops a session that has had no attached stream and no running POST for longer than the idle TTL: `DEFAULT_SESSION_TTL_MS` = 5 min, set with `new SessionStore({ ttlMs })`, `createAgentApp({ sessionTtlMs })` or the env `A2UI_SESSION_TTL_MS`. Every stream attach and detach and the start and end of every POST restart the idle clock; the store sweeps every min(TTL, 30 s) on an unref'd interval (`sweep()` can be called directly, the clock is injectable with `now`). Dropping a session clears its timers, aborts its signal and ends its stream. `SessionStore.close(id)` closes a session explicitly (`DELETE /a2ui/sessions/<id>`), and the server closes a session after it sends `reset`. The client sends `DELETE /a2ui/sessions/<id>` (fetch with `keepalive`, response ignored, failures only logged) on `SseTransport.close()`; on `pagehide`, which suspends the transport and keeps the page's UI (a bfcache `pageshow` with `persisted` resets the store and creates a new session); after a lost session; and for a handshake that resolved after it was abandoned. `useAppSession` postpones `init()` by a microtask, so StrictMode's mount/cleanup/mount leaves exactly one live session: the throw-away instance is disposed before it sends its handshake.

### 3.11 Server endpoints (contract)

| Method | Path | Body / query | Response |
|---|---|---|---|
| GET | `/health` | | `{status, uptime, sessions}` |
| GET | `/a2ui/capabilities` | | `{"1.0": {supportedCatalogIds, acceptsInlineCatalogs: false}}` |
| GET | `/catalogs/tswebui/v1/catalog.json` | | generated catalog (also `rules.txt`, `examples/index.json`) |
| POST | `/a2ui/sessions` | `{path?, metadata}` | `201 {sessionId}`, 400 invalid |
| GET | `/a2ui/sessions/:id/stream` | `Last-Event-ID` | SSE, 404 unknown session |
| POST | `/a2ui/sessions/:id/messages` | `{messages, metadata?}` | `200 AgentToRendererMessage[]`, 400 invalid (problem JSON with Ajv path), 404 |
| DELETE | `/a2ui/sessions/:id` | | `204`, 404 unknown session (problem JSON) |
| POST | `/api/uploads` | multipart | section 9 |
| GET/DELETE | `/api/uploads/:id` | | section 9 |
| GET | `/api/ruian/suggest?q=` and `/api/ruian/address/:code` | | section 9.4 |

The server validates every incoming client message and, in dev and test, every outgoing batch (throws on invalid, so scenario bugs fail tests). The outgoing check knows the components sent earlier, so it finds a composition violation across batches.

### 3.12 Blueprints and DataSource (D41)

`@tswebui/agent/blueprints/*` builds whole agents from options. Each blueprint returns a `Scenario` (cs | en). Wrap it in `withLanguage` for `inProcessConnection`, or pass it to `createAgentApp({agent})` on the server. Texts are a `string` or `{cs, en}`. A blueprint creates each surface, a dialog included, with one `createSurface` that carries its first components and data model.

1. `shellApp({title, logo?, pages, footer?, surfaceId?})`: AppShell, TopBar and Sidebar. Each page has an `id`, a client path (default `/` for the first page, else `/<id>`), a Sidebar `title`, an optional `icon` and `section`, its own components (`content(lang)`, first one is the page root) and/or a hosted `agent` whose surfaces render below the content (`host.ts`). Navigation follows D43: the session starts on `ctx.path`, Sidebar items call `navigate`, the `navigate` action swaps the page. Pages without any `section` give a flat Sidebar. `localeChanged` resends frame and page.
2. `crudResource({name, title, source, fields, key?, pageSize?})`: the surface `<name>` holds a server-mode Table (`query` → `source.list`, row click → open, create button → empty record) and a Toaster. The record opens on the surface `<name>-editor` as a modal Window with a Form. Save calls `create`/`update`, Delete (Button `confirmation`) calls `remove`. `FieldErrors` go to the Form `errors` map (`/record/<field>`), other errors become a danger toast. After a write the Window closes and the session's last query is reloaded. Field types: `text`, `longText`, `email`, `number` (NumberField), `date` (DateTimeInput), `boolean` (CheckBox).
3. `DataSource`: `list({query, columns, locale}) → {rows, total}`, `get`, `create`, `update`, `remove`. `memorySource({rows, key, newId, validate})` answers with the Table engine (`applyTableQuery`). `restSource({url, fetch, headers})` maps to `GET url?page&pageSize&sort=key:dir,…&search&filter.<key>`, `GET/PUT/DELETE url/:id` and `POST url`. A 422 answer `{errors}` becomes `FieldErrors`, any other failure becomes `DataSourceError`.

### 3.13 Function calls between the agent and the renderer

`protocol/src/rpc.ts` holds what both ends share: the message builders, `RpcError` and the calls that wait for an answer (`PendingCalls`). A call is found by its `functionCallId` and waits `DEFAULT_CALL_TIMEOUT_MS` (30 s) unless it says otherwise.

**Agent to renderer.**

- `ctx.callRenderer(name, args, {catalogId, surfaceId, timeoutMs})` in an agent, or `SessionStore.callRenderer(sessionId, name, args, options)` outside it, sends `callRendererFunction` and resolves to the value (`null` of a void function). `catalogId` defaults to our catalog.
- The renderer runs the function in its place in the batch (`core/rendererCalls.ts`) and answers with `rendererFunctionResponse`. Bindings in the arguments read the data model of `surfaceId`, or an empty one without it.
- Only `agentOnly` and `rendererOrAgent` functions run, including those nested in the arguments; this is checked before anything runs. A refused caller, an unknown function, catalog or surface, an undeclared argument and missing user activation answer `INVALID_FUNCTION_CALL`; a function that throws answers `EXECUTION_ERROR`. A call with a malformed payload is answered with an `error` message.

**Renderer to agent.**

- A function of a bound prop, `@checks` or an action that the renderer does not have is sent as `callAgentFunction`. A catalog function calls the agent with `ctx.callAgent(call)`, other code with `client.callAgentFunction(surfaceId, call)`; both return a Promise.
- A binding has no value until the answer arrives, then the component renders again. Identical calls on a surface share one request and its answer, which stays cached with the surface.
- A check asks at once when its component mounts. After a change of the data it reads, its agent calls wait until the data has been still for 300 ms (`CHECK_DEBOUNCE_MS`), while the local rules answer at once; then they ask anew (`since`), because an answer from before the change may be out of date. A rule that waits does not fail, neither does one whose call nobody answers in time.
- `deleteSurface` cancels the calls of the surface; the end of the session cancels all of them. A late answer is ignored and logged.
- The agent answers in `onFunction`; `agentFunctions({name: fn})` builds it from a registry. A name outside it answers `UNKNOWN_FUNCTION`. An `RpcError` thrown by the function keeps its code and message; any other exception answers `EXECUTION_ERROR` without its text.
- The answer comes in the reply to the POST or in any later batch.

**Limits.**

- An `agentOnly` function is not for the UI: a message that binds it to a prop or puts it in an action or a check is refused with `VALIDATION_FAILED` where messages are validated, and the renderer never runs it for the UI.
- Functions inside a `formatString` template and values a widget resolves itself (`api.resolve`, for example a Button's `confirmation`) run only in the renderer.
- Where messages are validated, a function outside the catalog is refused unless the validator was created with `openFunctions`, as the one of the development client is. An agent that advertises its functions adds them with `buildCatalog(components, agentFunctions)`.
- An action that calls the agent resolves all its arguments, also those `and` and `or` would skip.

**Callers of our functions.** `rendererOrAgent`: `getLocale`, `getTheme`, `getTimeZone`, `setTimeZone`, `navigate`, `download`, `focus`. `rendererOnly`: `setLocale` and `setTheme`, which are the person's own preferences (D7), and the 14 basic functions, as upstream declares them.

---

## 4. Catalog definition

### 4.1 Identity and versioning

- `catalogId` = `$id` = `https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json` (D22). The `v1` segment is the major version.
- Additive changes (new component, new optional prop, new enum value) keep `v1` and bump `metadata.extensions.tswebui.version` (semver) inside the JSON plus a CHANGELOG entry (from M11 on, see 4.3). Breaking changes create `v2` with a new id. The client advertises every id it supports.
- The client also supports and advertises the official basic catalog `https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json` (D38). Surfaces on this id validate against the official basic schema and render with our implementations of the 18 basic components.

### 4.2 Source of truth: TypeBox (AD4)

Reason for TypeBox over zod: TypeBox schemas are JSON Schema objects, so `$ref` to `common_types.json`, `allOf` with `ComponentCommon`, and `unevaluatedProperties: false` are expressed exactly like in the official schemas. zod 4 `toJSONSchema` needs overrides for every external `$ref` and the output drifts from the official shape. Ajv validates both the official and our schemas with one engine.

```ts
// catalog/src/schema/common.ts
export const DynamicString = Type.Unsafe<DynamicStringT>({ $ref: `${COMMON}#/$defs/DynamicString` })
export const ComponentId   = Type.Unsafe<string>({ $ref: `${COMMON}#/$defs/ComponentId` })
export const ChildList     = Type.Unsafe<ChildListT>({ $ref: `${COMMON}#/$defs/ChildList` })
export const ActionRef     = Type.Unsafe<ActionT>({ $ref: `${COMMON}#/$defs/Action` })
export const Checkable     = { $ref: `${COMMON}#/$defs/Checkable` }
// COMMON = 'https://a2ui.org/specification/v1_0/common_types.json' (the build writes the refs relative, 1.12)

// catalog/src/schema/NumberField.ts
export const NumberFieldProps = Type.Object({
  component: Type.Literal('NumberField'),
  label: DynamicString,
  value: Type.Optional(DynamicNumber),
  min: Type.Optional(Type.Number()), ...
}, { description: '...' })
export const NumberFieldSchema = componentSchema(NumberFieldProps, { checkable: true })
// componentSchema() wraps: { type:'object', allOf:[ComponentCommon, CatalogComponentCommon, Checkable?, props], unevaluatedProperties:false }
export type NumberFieldDef = Static<typeof NumberFieldProps>
```

- `CatalogComponentCommon` in our catalog: `weight` (basic) plus `visible: DynamicBoolean` (default true; `false` renders nothing and removes the grid cell from Form column computation, catalog X3).
- Every prop has a `description` written for an LLM (what it does, default, when to bind it to a path).
- The 18 basic schemas are written in TypeBox to reproduce the official ones. A test compares them structurally with the vendored basic catalog (after removing our added props and enum values) so drift is caught.

### 4.3 Generation

`packages/catalog/src/build/` builds everything in memory and deterministically from the TypeBox sources found in `src/components/*/schema.ts`:

- `buildCatalog()`: `$schema`, `$id`, `catalogId`, `protocolVersion` (`"1.0"`), `title`, `description`, `instructions` (the rules text), `metadata.extensions.tswebui.version`, `components` (50, catalog.md §3), `functions` (the 14 basic ones and our 9, 3.5), `$defs.{CatalogComponentCommon, anyComponent (with discriminator), anyFunction}`.
- `buildRules()`: LLM rules text (required props, C1/C2, how to bind outputs).
- `buildBindingMap()` (3.4).
- examples: every `src/components/*/examples/*.json` as a full message list.

The server (serves the catalog over HTTP) and the tests call these functions directly. During the port nothing generated is committed, so component tasks touch only their own folder and can run in parallel. M11 adds `scripts/build-catalog.ts`, which writes the snapshot `catalogs/tswebui/v1/{catalog.json, rules.txt, binding-map.json, components.md, llms.txt, examples/}`, commits it, and adds `pnpm catalog:check` (regenerate + `git diff --exit-code packages/catalog/catalogs`) to `pnpm verify`.

### 4.4 Typing implementations from the schema

```ts
export default defineComponent({
  name: 'NumberField',
  impl: (p: WidgetProps<NumberFieldDef>) => ...,   // p.props is ResolvedProps<NumberFieldDef>
})
```

`ResolvedProps<T>` maps `DynamicStringT -> string | undefined`, `DynamicNumberT -> number | undefined`, `DynamicBooleanT -> boolean | undefined`, `DynamicStringListT -> string[] | undefined`, keeps `ActionT`, `ComponentId`, `ChildListT` raw. A typo in a prop name is a compile error.

### 4.5 Tests binding implementation to schema

1. Registry set equals catalog `components` keys.
2. Every component has at least 2 examples (`minimal.json` with only required props, `full.json` with every prop). Each validates against `agent_to_renderer` with our catalog.
3. Every example renders in jsdom through `LocalSession` without an error boundary hit and without console errors.
4. All official `schemas/a2ui/v1_0/catalogs/basic/examples/*.json` (43 files) validate against our catalog with `catalogId` swapped (superset guarantee, AD5) and render without errors.
5. Basic schema drift test (4.2).
6. `binding-map.json` snapshot test.

### 4.6 Wire contract rules of our catalog

- C1. Anything a component produces that must outlive one event (selected row keys, current month, query, uploaded files) is written through a two-way bound prop. Actions read it with `{"@path": ...}` in their context. Per-event facts are added to the context by the component as documented per component in `catalog.md` (X5: `{value}`, `{query}`, `{rowKey, row, column}`, `{card, from, to, index}`, ...).
- C2. Actions defined for collection items (`Table.rowAction`, `Table.rowMenu[].action`, column `action`, `Kanban.moveAction/openAction`, `Calendar.openAction`, `Sidebar.navigateAction`) are resolved in the item scope: relative paths resolve against the item (`{"@path": "id"}` -> `/orders/rows/3/id`). This requires the collection prop to be bound to a path.
- C3. Values are plain JSON (D11): dates and times as ISO 8601 strings (4.7), files as `FileRef` (section 9), option values keep their JSON type (string, number or boolean).
- C4. A component never decides business logic. It writes local state and fires actions. The only client-owned state outside the data model is theme, locale, sidebar state and the last skin (D7, D15), the only values in `localStorage`.

### 4.7 Date and time values (C3)

- `enableDate` only: `"YYYY-MM-DD"` (no time, no zone).
- `enableTime` only: `"HH:mm"` (`"HH:mm:ss"` when `seconds: true`).
- both: local wall time with offset, `"2026-10-16T14:30:00+02:00"`.
- empty: `""` (spec says initialize with an empty string). Clearing writes `""`, never `null`/`undefined` (fixes TSWebUI D8).
- D17 fixes this format.

### 4.8 Component inventory

The single numbered inventory is `catalog.md` §3: 54 components, C01 to C54 (18 basic components with spec props kept per D9/D20, TSWebUI form atoms and containers per D2, Table per D5, shell per D7, Omnibus extras per D8, Badge/Avatar/Progress and a separate Switch per D24). Props, defaults, two-way bound values and acceptance tests are defined there per component. This document no longer keeps its own list.

Names fixed by the reconciliation: `AddressAutocomplete` (C34, was `AddressField` here), `ImageUpload` (C32, separate component, was `FileUpload variant: image` here), `Switch` (C23, separate, was `CheckBox variant: switch` here), `Accordion` (C15). Common input props are catalog §2.1 (FB), not the list that was here.

### 4.9 Form (D2)

Form semantics (grid rows, tabs, field registry, client checks versus server errors, footer roles, `data` context, keyboard K1 to K4) are specified in `catalog.md` C35 and §5. Keyboard rules follow D18: Enter in a field submits only after client checks pass; Escape closes an open popup or dialog, else triggers the Form's cancel button when the Form has one; Escape never clears a field. A shared `FieldShell` (label slot `min-h-8`, message slot `min-h-4`, required `*` plus sr-only text, ported from `ts-form-field.tsx`) is used by every input, also outside a Form.

---

## 5. Theming

- Tailwind 4 CSS-first (`@import "tailwindcss"`, `tw-animate-css`, `@plugin "@tailwindcss/typography"`, `@custom-variant dark (&:is(.dark *))`, `@theme inline`) copied from TSWebUI `src/app/globals.css`. shadcn neutral oklch tokens (`--background, --foreground, --card, --popover, --primary, --secondary, --muted, --accent, --destructive, --border, --input, --ring, --chart-1..6, --sidebar-*`, `--radius 0.625rem`).
- Hard-coded colors from TSWebUI (button primary/success/warning/info, infobox variants, process button-group, window traffic lights) become tokens `--success, --warning, --info` (+ `-foreground`), light and dark (fixes TSWebUI R5).
- Theme preference `light | dark | system`, stored in `localStorage['tswebui-a2ui:theme']`, effective theme as `.dark` class and `color-scheme` on `<html>`, live `prefers-color-scheme` listener (Omnibus `createThemeStore`). `index.html` contains a pre-paint script that sets the class before React loads.
- A skin changes the tokens at runtime as CSS variables on `<html>` ([skin guide](../guide/skin-guide.md)). The pre-paint script applies the last one.
- Toggles: built into `TopBar` (`showThemeToggle`, default false, catalog C44) as the TSWebUI `ModeToggle` dropdown with localized labels. Agents can also call `setTheme` via `action.functionCall` and read `getTheme()`.
- Fonts: Geist and Geist Mono self-hosted via `@fontsource-variable/geist` and `@fontsource-variable/geist-mono` (replaces `next/font`), exposed as `--font-sans`, `--font-mono`.

---

## 6. Locale

- Supported: `cs` (default, `cs-CZ`) and `en` (`en-GB`: day/month/year, 24 h, D16). One date parser serves both. Times display in the browser timezone (catalog F6). Preference in `localStorage['tswebui-a2ui:locale']`, initial from `navigator.languages`. `localStorage` holds only theme, locale, sidebar state and the last skin (D15).
- Library strings: TSWebUI `locale/{types,cs,en,context}.ts` ported to `catalog/src/runtime/strings/` (one file per namespace, each holding cs and en). Namespaces kept: `table`, `form`, `window`, `sidebar`. Removed: `formEditor` (D6), `nav`, `demo`. Added: `common`, `file`, `media`, `preview`, `modal`, `kanban`, `calendar`, `chart`, `stat`, `toast`, `ruian`, `theme`, `locale`, `avatar`, `connection`, `inspector`, `errors`. Function-valued entries (`pageOf`) become ICU-style templates with named parameters (catalog.md §7). All hard-coded strings found in TSWebUI (Czech in combobox filter, English in ModeToggle, window title, datetime aria-label, CopyButton) move into these tables. A test asserts `cs` and `en` have identical key sets.
- Formatting: `Intl.NumberFormat`, `Intl.DateTimeFormat`, `Intl.PluralRules` with the active locale, date-fns locales `cs`/`enGB` imported explicitly (not all locales). The basic functions `formatNumber/formatCurrency/formatDate/pluralize` use the client locale and re-run on locale change (`deps: ['locale']`).
- Agent content strings (labels, titles, messages, options) are sent by the agent and not translated by the client. The agent learns the locale from `Accept-Language` on session creation and on every POST, and from `getLocale()` in action contexts.
- Locale switch: `TopBar.showLocaleToggle` (TSWebUI `LocaleToggle` with flags). `TopBar.localeChangeAction` (optional Action) fires after a switch so the agent can resend content (D28), typically with context `{"locale": {"@call": "getLocale"}}`. The same exists for theme (`themeChangeAction`).

---

## 7. Shell model (D7)

### 7.1 Components

Props and behaviour: `catalog.md` C43 AppShell, C44 TopBar, C45 Sidebar, C46 Window. Notes that belong to the architecture:

- AppShell sidebar open/collapsed state is a client preference stored in `localStorage['tswebui-a2ui:sidebar']` (D15). A bound `sidebarOpen`/`sidebarCollapsed` prop wins over the stored value.
- TopBar hosts the theme toggle, the locale toggle and the connection status indicator (`showConnectionStatus`, 3.10). `themeChangeAction` and `localeChangeAction` let the agent react (D28).
- Window traffic lights become real `<button>`s with labels. `modal: true` is the way to show agent-opened dialogs (D23).

### 7.2 Placement (AD8)

- Shell surface: the latest surface whose root is `AppShell`. Rendered full-viewport. Other non-window surfaces render stacked inside the AppShell content region, after the shell's own `content`, in creation order.
- Plain mode (no shell surface): all surfaces stacked full-width in creation order.
- Every `Window` component renders through a portal into the WindowLayer: the AppShell content region in shell mode, the viewport otherwise. A surface whose root is a `Window` is therefore a floating window (recommended pattern: one surface per window, so each window has its own data model and `deleteSurface` closes it).

### 7.3 Window manager behaviour

- Z-order: focus (pointer down or keyboard focus inside) brings to front. Order is client-local.
- Position and size are client-local, clamped to the layer, follow layer resize (ResizeObserver). Initial values from props. Auto-fit height on first mount (TsWindow behaviour). New windows cascade by 24 px when no `top/left` is given.
- Minimize to 200x40 in place, maximize to the layer, double-click title toggles maximize, center and fit-to-content buttons (TsWindow). If `state` is bound, these write it.
- Keyboard: Tab cycles inside the window, Escape closes when `modal` (D18), Ctrl+F6 cycles windows (D31). `role="dialog"`, `aria-labelledby` the title, `aria-modal` when `modal`.
- Close: if `open` is bound, write `false`. Then dispatch `closeAction` if set (the agent typically sends `deleteSurface`). With neither, the client hides it locally and logs it.
- `modal: true` adds a backdrop over the layer and traps focus.

### 7.4 Navigation pattern (server scenario `shell`)

Shell surface root `AppShell` -> `TopBar`, `Sidebar` (sections bound to `/nav/sections`, `activeItem` bound to `/nav/active`), `content` = a `Column` whose children the agent swaps with `updateComponents` on `navigate`. Windows are separate surfaces. The URL, history and deep links follow D43.

Demo pages: the section Overview holds Home (what the demo shows, a link to tutorial T1 and to the standalone gallery) and the tutorials T1–T4 (`shell/tutorials.ts`, paths `/tutorial-1` to `/tutorial-4`). A tutorial page is a Card with Markdown and hosts a live demo below it: T1 an action and its reply, T2 a POST reply followed by stream pushes, T3 `crudResource` over `memorySource`, T4 `crudResource` over `restSource` on the demo orders API `/api/demo/orders` (`shell/orders.ts`, mounted by `createApp`). The sections Scenarios, Component gallery and Links follow.

---

## 8. Table (D5)

### 8.1 Props (both modes)

Props, `TableColumn` and acceptance tests are defined in `catalog.md` C36 (master). Removed by D13: XLSX import and export, the import dialog, `showImportButton`, `showExportButton`, `columnsRequiredForImport`, `excludeFromExport`, `importResult`, and table state persistence (`persistStateKey`, `persistence.ts`).

Client mode is a 1:1 port of TsTable from `origin/main` (#66) including the `filters.ts` grammar and the sticky/pinned logic. `onDataChange` (D1 defect) is not ported. The pure query engine (filter, global search, sort with `localeCompare(locale, {sensitivity: "accent"})`, paginate) moves to `catalog/src/table-query` so the server reuses it.

### 8.2 Server mode contract

Additional props: `query` (two-way, required in server mode), `rowCount: DynamicNumber`, `queryAction: Action` (required), `loading`. Combobox column filters use the column's `filterOptions` (catalog C36).

```ts
type TableQuery = {
  page: number                                   // 1-based (catalog C36)
  pageSize: number
  sort: Array<{ key: string; dir: 'asc' | 'desc' }>   // [] = unsorted; TsTable sorts by one column, array kept for future multi-sort
  filters: Record<string, string>                // raw filter-language strings per column key (filters.ts grammar)
  search: string                                 // global search
  selectionView?: 'selected' | 'unselected'      // selection view; absent = all rows
  selectedKeys?: Array<string | number>          // every selected key; present only with selectionView
}
```

Flow:

1. User changes sort, filter, fulltext, page, page size or the selection view.
2. Table writes the new `TableQuery` to `query`. Filter, search or selection view change resets `page` to 1.
3. Table dispatches `queryAction` with `coalesceKey = surfaceId/componentId/query`. Column filter debounce 500 ms (TsTable value), global search 300 ms, other changes immediately.
4. Agent context example: `{"query": {"@path": "/orders/query"}}`.
5. Agent replies with `updateDataModel` for `rows` (current page only) and `rowCount` (total after filters, search and the selection view).
6. While the dispatch promise is pending, the table keeps the old rows and the app's busy overlay shows the wait (no second spinner in the table; its own overlay follows only `loading`).
7. If `rowCount > 0` and `(page - 1) * pageSize >= rowCount`, the table clamps to the last page and repeats from step 2.
8. On mount: if `query` is empty, the table writes the defaults (`page 1`, `pageSize`, `defaultSorting`, `predefinedFilters`) and fires `queryAction` once. Nothing is restored from storage (D13).

Server-mode specifics: selection keys persist across pages. Select-all selects the current page. Row-scope actions resolve against `rows` (`/orders/rows/<i>`).

Selection view: the funnel toggle (all → selected → unselected, before the pagination, B40) shows once any key is selected, on any page. A toggle click writes `selectionView` and every selected key as `selectedKeys` (page 1, dispatched at once); in `all` both fields are omitted, so a query without a view is unchanged. While a view is on, a selection change re-sends the keys at once (the page stays, step 7 clamps it), and an empty selection (unselect all, or the agent clearing `selection` after a bulk action) goes back to `all`. The agent keeps the rows whose `rowKey` value is (or is not) in `selectedKeys`, by string form (`"2"` matches `2`), after filters and search and before sort and paging; a row without a key is never selected. The client never filters a server page. `applyTableQuery(rows, columns, query, locale, { rowKey })` applies it; `memorySource` passes its key field and `restSource` sends `view=selected|unselected` and one `selected=<key>` parameter per key.

The demo server implements `queryAction` with `applyTableQuery(allRows, columns, query, locale)` from `catalog/table-query` over 100 000 generated rows.

---

## 9. File upload, image and RÚIAN

### 9.1 Upload endpoint (demo server)

- `POST /api/uploads`: `multipart/form-data`, one field `file`. Limits: `UPLOAD_MAX_BYTES` default 10 MiB (413 on excess), MIME allowlist configurable (415). Storage: `.data/uploads/<id>` in the working directory (the demo: `apps/server/.data/uploads`) plus a JSON sidecar, cleared on restart in demo mode. Response `201`:

```json
{ "id": "01JABCDEF...", "name": "faktura.pdf", "size": 48213, "type": "application/pdf",
  "url": "/api/uploads/01JABCDEF...", "uploadedAt": "2026-10-16T14:30:00+02:00" }
```

- `GET /api/uploads/:id`: bytes, `Content-Type` from sidecar, `Content-Disposition: inline; filename*=UTF-8''...`, `X-Content-Type-Options: nosniff`.
- `DELETE /api/uploads/:id`: 204.
- Upload URL is the optional component prop `uploadUrl` sent by the agent (default `/api/uploads`). A relative URL resolves against the agent server (`AgentUrlProvider`, from the connection), an absolute one is used as is (D43, replaces the client-only URL of D27).

### 9.2 Value in the data model

```ts
type FileRef = { id: string; name: string; size: number; type: string; url: string }
```

The value is always `FileRef[]` (D29); `multiple: false` keeps at most one element. The component uploads on selection (XHR with progress), shows per-file progress and errors (local state, localized), and writes the bound value only after the upload succeeds. Remove deletes from the value (the server file is not deleted). An agent action reads the value via its context. No `File` objects or data URLs in the model (fixes H1, replaces Omnibus data-URL inlining). Component spec: `catalog.md` C31.

### 9.3 Image (D8)

`ImageUpload` (catalog C32) is FileUpload with `accept` fixed to `image/*`, thumbnails from `FileRef.url`, and a click that opens a `Preview` (C09) in a Modal. Display of an existing image uses the basic `Image` component with `url: {"@path": "/x/photo/0/url"}`.

### 9.4 RÚIAN address (D8)

Verified upstream on 2026-10-16:

- Fulltext: `GET https://vdp.cuzk.gov.cz/vdp/ruian/adresnimista/fulltext?adresa=<q>` -> `{"polozky": [{"kod": 22282475, "nazev": "Na Petřinách 276/10, Veleslavín, Praha 6"}], "existujiDalsiPolozky": false}`.
- Detail: `GET https://vdp.cuzk.gov.cz/vdp/ruian/adresnimista?kodAd=<kod>&mediaType=xml` -> XML `VdpExportPrvku/PrvkyAdresniMisto/Zaznamy/AdresniMisto` with `Kod, TypCislaDomovniho, CisloDomovni, CisloOrientacni, CastObceKod, CastObceNazev, UliceKod, UliceNazev, ObecKod, ObecNazev, VolebniOkrsekKod, VolebniOkrsekCislo, Psc, ObvodPrahyKod, ObvodPrahyNazev, MomcKod, MomcNazev`.

Proxy (port of `reference-ruian/proxy_server.js` into Hono, XML parsed with a real parser instead of regex):

- `GET /api/ruian/suggest?q=<text>` (min 3 chars) -> `{ items: [{ kod: number, text: string }], more: boolean }`.
- `GET /api/ruian/address/:kod` (digits only, else 400) -> `Address` as defined in `catalog.md` C34. 60 s in-memory cache, 5 s upstream timeout, 502 on upstream failure.

The `Address` value type is `catalog.md` C34 (master). Element names that are not confirmed against the live service (`TypCislaDomovniho` value 2 = č.ev., orientation letter element) are verified by the fixture task.

`AddressAutocomplete` component (C34): `value: Address | null` (two-way), `label`, common input props, checks, `changeAction?`. It calls the proxy directly from the client (prop `ruianUrl`, default `/api/ruian`, resolved against the agent server, D43), debounced 300 ms, Combobox UI. Keystrokes do not round-trip through the agent. On selection it fetches the detail and writes the `Address`.

---

## 10. Testing strategy and quality gate

### 10.1 Vitest projects (`vitest.config.ts`, `test.projects`)

| Project | Environment | Scope |
|---|---|---|
| protocol | node | pointer, validator, integrity, official schema cases, conformance (data model, paths, expressions, functions) |
| renderer-core | node | store, resolve, functions, checks, actions, client queue, transports (SSE against in-process Hono app) |
| renderer-react | jsdom | ComponentNode, error boundary, ShellHost, two-way binding, templates |
| catalog | jsdom | every component, runtime stores, strings parity, catalog generation tests (4.5) |
| server | node | routes via `app.request()`, scenarios (every outgoing batch validated), uploads, RÚIAN with mocked upstream |
| client | jsdom | boot, inspector, gallery index |

jsdom setup ported from TSWebUI `vitest.setup.ts` (jest-dom, cleanup, ResizeObserver, scrollIntoView) plus `hasPointerCapture/releasePointerCapture` mocks for Radix.

### 10.2 Component DOM tests (every component)

Harness `renderA2UI(messages, { catalog, locale, theme })` from `renderer/react/testing`: mounts a `LocalSession`, returns `{ container, client, dispatched, data(path), user }`. Each component test file covers:

1. `minimal.json` and `full.json` examples render, no error chip, no console error.
2. Bound read: `updateDataModel` changes the DOM.
3. Two-way write: user interaction updates the bound path, literal values are not written.
4. Actions: exact dispatched payload (`name`, `sourceComponentId`, resolved `context`, item scope where relevant).
5. Checks and `error` display rules (touched, submit, always) where Checkable.
6. Keyboard and ARIA: role, label, focus order, keys listed in the component spec.
7. `vitest-axe` has no violations.
8. Locale: one assertion in `cs` and one in `en` for library strings and formatting.

### 10.3 Protocol conformance against official artifacts

- Official schema cases: all `schemas/a2ui/v1_0/test/cases/*.json` run through our Ajv setup with `catalog.json` mapped to the basic catalog. Our verdict must equal `valid` for every case.
- Official examples: `catalogs/basic/examples/*.json` validate and render (basic catalog id and our catalog id).
- Conformance YAML: the loader is `protocol/src/conformance/`, the runners are `protocol/test/conformance/` (`resolve_path`, `validate`, `validate_common_type`) and `renderer/test/conformance/` (the other actions). The loader selects the cases of the mapped actions that declare version 1.0 or none, whose messages carry no other version and whose catalog paths map to a vendored file. `conformance/skip/files.json` names whole files that do not run, `conformance/skip/<action>.json` marks single cases as skipped, each with its reason. The exact rules, the path mapping and the counts are in [`conformance/SOURCE.md`](../../packages/protocol/conformance/SOURCE.md); `protocol/src/conformance/load.test.ts` snapshots the selection.
- Vendored files record the source commit and the paths in `SOURCE.md`. An update is a deliberate task.

### 10.4 End-to-end (Playwright, chromium)

- `e2e/gallery.spec.ts`: every component page in the gallery renders, light and dark, cs and en, no console errors, axe scan.
- `e2e/scenarios/*.spec.ts`: one spec per server scenario (11.1) running the real server and client (`webServer` entries in `playwright.config.ts`, ports 5173 and 8787).
- `e2e/reconnect.spec.ts`: kill and restart the server, client shows `reconnecting`, recovers with a new session.
- `e2e/inspector.spec.ts`: hotkey and log (Omnibus `inspector.spec.ts`).
- Visual: `toHaveScreenshot` on gallery pages, run by `pnpm e2e:visual`, snapshots per platform, not part of the per-task gate (R8).

### 10.5 Lint, typecheck, scripts

```
pnpm lint          = biome ci .
pnpm typecheck     = tsc -b
pnpm test          = vitest run --coverage
pnpm catalog:check = build catalog + git diff --exit-code packages/catalog/catalogs   (added in M11)
pnpm verify        = lint && typecheck && test (&& catalog:check from M11 on)
pnpm e2e           = playwright test --project=chromium (excludes visual)
pnpm e2e:visual    = playwright test --grep @visual
```

Coverage thresholds (v8): protocol 95% lines, renderer core 90%, renderer react 85%, catalog 80%, server 80%. CI (`.github/workflows/ci.yml`): `corepack enable`, `pnpm install --frozen-lockfile`, `pnpm verify`, `pnpm exec playwright install --with-deps chromium`, `pnpm e2e`.

### 10.6 Quality gate for every change

A task is done only when all of these hold, with the command output as evidence:

1. `pnpm verify` exits 0.
2. `pnpm e2e` exits 0 when the task touches `apps/*`, ShellHost, transport, Form, Table or Window.
3. New or changed behaviour has tests in the same task. Component tasks satisfy all 8 points of 10.2 and add both examples.
4. A component task touches only its own folder `packages/catalog/src/components/<Name>/` plus the files listed in its task (no shared index, no committed generated catalog before M11, no `package.json`/lockfile change). From M11 on, catalog changes regenerate the snapshot and update the catalog `CHANGELOG` in the same commit.
5. New library strings exist in `cs` and `en` (strings parity test).
6. No `any` in exported types, no `biome-ignore` without a reason comment, no new dependency without an exact pinned version.
7. Source repos (`Omnibus`, `TSWebUI-shadcn`) are unchanged.

---

## 11. Phasing

### Implementation status

- M00 Foundations: done; the pnpm workspace, pinned dependencies, Biome, `tsc -b`, Vitest, Playwright, CI and the agent guide `CLAUDE.md` are in place.
- M01 Protocol package: done; protocol types, JSON Pointer, Ajv validation, the integrity checker and the vendored official schemas and conformance files are in `packages/protocol`.
- M02 Renderer core: done; the DOM-free engine (store, bindings, functions, checks, actions, surfaces, transport) passes the official conformance suites.
- M03 Renderer React: done; the React adapter, ShellHost, error boundary and the `renderA2UI` test harness are in place.
- M04 Catalog infrastructure: done; TypeBox schemas, catalog, rules and binding-map generation, folder discovery, theme, locale and string namespaces are in place.
- M05 Basic primitives and content components: done; all basic catalog components and the content components render per catalog.md.
- M06 Form inputs and Form container: done; every input atom and the Form container with tabs, checks, footer roles and the server `errors` map are implemented.
- M07 Table: done; client mode (TsTable port) and server mode (§8.2) pass the C36 acceptance tests.
- M08 Application shell: done; AppShell, TopBar, Sidebar and Window with the window manager are implemented.
- M09 Extras: done; files, pickers, RÚIAN address, Kanban, Calendar, Chart, Stat, Stepper and Toaster are implemented.
- M10 Demo server and scenarios: done; the Hono server with SSE, outgoing validation, uploads, the RÚIAN proxy and all 14 scenarios of §11.1 runs.
- M11 Client app, gallery, e2e and hardening: in progress; the client, inspector, gallery, e2e and visual suites, coverage thresholds, bundle budget and catalog snapshot are done, and the documentation (`tswebui-docs/guide/`) is the last task.

### 11.1 Demo scenarios

One folder per scenario in `apps/server/src/scenarios/<name>/`, one e2e spec `e2e/scenarios/<name>.spec.ts`.

| Scenario | Content | Components |
|---|---|---|
| `content` | Text variants, Markdown, media, Badge, Avatar, Alert, Progress, layout, Accordion, Tabs, Modal with a confirming Button, Toaster for action reports | C01–C08, C10–C18, C42, C47, C48 |
| `basic-examples` | Every official basic example (43), once, with the basic `catalogId` and a caption with its name | 18 basic |
| `errors` | Deliberately invalid messages, `VALIDATION_FAILED` round trip, corrected resend | Text, Column, Button, Toaster (C42) |
| `shell` | AppShell, TopBar, Sidebar navigation (7.4), locale resend (D28) | C43–C45, C01, C07, C13, C47 |
| `windows` | Window surfaces, agent-opened modal Window (D23), `closeAction` → `deleteSurface`, Modal with trigger | C46, C16, C18 |
| `form-basic` | Every input in one Form with checks, `dataPath`, footer roles, server `errors` map | C19–C30, C35, C06, C08, C17, C18 |
| `form-tabs` | Tabbed Form, errors in an inactive tab, RelationshipPicker, Toaster for status reports | C35, C33, C14, C42 |
| `table-client` | TsTable feature tour in client mode, Toaster for action reports | C36, C07, C42 |
| `table-server` | Server mode over 100 000 rows (8.2) | C36 |
| `upload` | FileUpload, ImageUpload, Preview, Image | C31, C32, C09, C02, C35 |
| `address` | AddressAutocomplete in a Form (9.4) | C34, C35 |
| `kanban` | Board with server-confirmed moves, Toaster, detail Window | C37, C42, C46 |
| `calendar` | Month navigation and events | C38, C16, C42 |
| `dashboard` | Chart, Stat, Stepper, Progress, live toasts | C39–C42, C48, C14 |

---

## 12. Risks and open questions

### 12.1 Risks

| Code | Risk | Mitigation |
|---|---|---|
| R1 | Ajv handling of `discriminator` with `$ref` branches and `unevaluatedProperties` across `allOf` may differ from the official `ajv-cli` run (**UNVERIFIED**). | First M1 task runs all official cases. Fallback: drop `discriminator` via `strict: false` and select the branch manually. |
| R2 | Ajv errors for large `oneOf` unions are noisy, giving poor `VALIDATION_FAILED` paths for LLM self-correction. | Branch selection by `component` const before reporting (3.9). Tests with typical LLM mistakes. |
| R3 | Superset enums (Icon names, Button variants) contradict the literal wording of D9. | Accepted by D20. Test: every official basic example stays valid (4.5). |
| R4 | Spec ambiguity (F5 to F12). | Schema wins, decisions recorded here, conformance subset pinned to one commit. |
| R5 | Per-node subscriptions plus function dependencies can over-render large tables and forms. | Change-aware notification (3.2), Table renders rows from one subscription, benchmark test with 1 000 rows in M7. |
| R7 | Radix in jsdom (pointer capture, portals) makes DOM tests flaky. | Setup mocks (10.1), Playwright for the hardest interactions (DnD, window resize). |
| R8 | Visual snapshots differ across OS and fonts. | Visual suite outside the per-task gate, self-hosted fonts. |
| R9 | RÚIAN upstream (vdp.cuzk.gov.cz) availability, rate limits and XML format can change. | Cache, timeout, recorded fixtures for tests, live check only in a manual script. |
| R10 | `pnpm` missing on the dev machine. | `corepack enable` documented in README and used in CI. |
| R11 | The TsTable source is TanStack Table v8, the target is v9.3.1 (D25). v9 changes construction (`useTable` + `tableFeatures`), row-model slots, state access, pinning names (`start`/`end`), sizing/resizing state and selection predicates, so a line-by-line copy breaks. | Every Table task names the v8 APIs it touches and their v9 replacements (catalog.md C36), verified against the migration skill shipped in `@tanstack/table-core` 9.3.1. Ported TS tests define parity. |
| R13 | Item-scope actions (C2) require bound collections. Agents passing literal rows get empty contexts silently. | Catalog descriptions, rules.txt, dev-mode console warning when an item action is dispatched with a literal collection. |

### 12.2 Open questions

Questions Q1–Q19 of this document are answered in [decisions.md](decisions.md): Q1 D19, Q2 D20, Q3 D21, Q4 D22, Q5 D23 (trigger stays required, Window `modal`), Q6 D24, Q7 D17, Q8 D16 (en-GB), Q9 D18, Q10 D26, Q11 D31 (Ctrl+F6), Q12 D30, Q13 D25 (latest majors from the start), Q14 D30, Q15 and Q17 removed with XLSX (D13), Q16 D27, Q18 D27, Q19 D28. Q23 is answered by D38. Component-level answers are listed in `catalog.md` §10.
