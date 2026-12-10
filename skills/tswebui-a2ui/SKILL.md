---
name: tswebui-a2ui
description: Build A2UI 1.0 server messages (createSurface, updateComponents, updateDataModel, deleteSurface) for the TSWebUI catalog. Use it when you generate or fix UI for a TSWebUI-a2ui client: forms, tables, dialogs, toasts, an app shell, or any payload whose catalogId is https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json.
---

# TSWebUI A2UI catalog

You write JSON messages of the official A2UI 1.0 protocol. The client renders them with the TSWebUI catalog, a superset of the basic A2UI catalog (forms, tables, app shell, extras).

- Catalog id: `https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json`
- Every message carries `"version": "1.0"`.
- Every prop of every component: [references/components.md](references/components.md) (generated from the schemas, with a minimal example per component).
- Binding rules C1–C3 and functions: [rules.txt](https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/rules.txt) (in the repository: [packages/catalog/catalogs/tswebui/v1/rules.txt](../../packages/catalog/catalogs/tswebui/v1/rules.txt)).
- Longer explanations with examples: [agent guide](https://github.com/janbkrejci/TSWebUI-a2ui/blob/main/tswebui-docs/guide/agent-guide.md) (in the repository: [tswebui-docs/guide/agent-guide.md](../../tswebui-docs/guide/agent-guide.md)).

Unknown props are invalid. Look a component up in `references/components.md` before you use it.

## Workflow

1. Create the surface with one `createSurface`: the TSWebUI `catalogId`, the first `components` and the `dataModel`. Change it later with `updateComponents` and `updateDataModel`.
2. The component tree is a flat list. Exactly one component has the id `root`, and every other component is reachable from it through child ids.
3. Keep data in the data model. Bind props to it with `{"@path": "/absolute/pointer"}`.
4. Pick components with the table in "Choosing components".
5. Validate before sending: `pnpm a2ui:validate messages.json` (or `-` for stdin, `--json` for machine output). Fix every error and every warning, then validate again.

A complete first batch:

```json a-2-ui
[
  {
    "version": "1.0",
    "createSurface": {
      "surfaceId": "orders",
      "catalogId": "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json",
      "components": [
        {"id": "root", "component": "Column", "children": ["title", "table"]},
        {"id": "title", "component": "Text", "text": "## Orders"},
        {
          "id": "table",
          "component": "Table",
          "rowKey": "id",
          "rows": {"@path": "/orders"},
          "columns": [
            {"key": "id", "title": "Code"},
            {"key": "customer", "title": "Customer"},
            {"key": "amount", "title": "Amount", "type": "number", "currency": "CZK"}
          ],
          "rowAction": {"event": {"name": "openOrder", "context": {"orderId": {"@path": "id"}}}}
        }
      ],
      "dataModel": {
        "orders": [
          {"id": "A-001", "customer": "Acme", "amount": 12500},
          {"id": "A-002", "customer": "Globex", "amount": 8300}
        ]
      }
    }
  }
]
```

User input reaches you only through actions. An action context reads values with `{"@path": ...}`, and some components add their own keys (for example `rowKey` and `row` for `Table.rowAction`). `references/components.md` lists the added keys under "Actions and their context".

## Choosing components

| I need | Use | Notes |
|---|---|---|
| A form with validation and submit | `Form` with separate inputs (`TextField`, `Select`, `DateTimeInput`, ...) in `rows` and Buttons in `footer` | `dataPath` (literal pointer) adds the form data to submit actions as `data`. `errors` binds server errors. |
| One input outside a form | The input alone (`TextField`, `Switch`, ...) with `value` bound to a path, plus a `changeAction` or a Button | No Form needed. |
| A list of records, all data on the client | `Table` (client mode, the default) with `rows` bound to a path | Sorts, filters, searches and pages locally. |
| A large data set paged by the server | `Table` with `"mode": "server"`, bound `query`, `queryAction`, bound `rowCount` | Answer each `queryAction` with the page in `rows` and the total in `rowCount`. |
| A dialog the agent opens | `Window` with `"modal": true` as the root of its own surface | Close it with `deleteSurface`. Do not use `Modal` for this: a Modal opens only from its `trigger` button (D23). |
| A dialog the user opens with a button | `Modal` with `trigger` and `content` | |
| Short notifications | `Toaster` with `items` bound to a path | Push `{id, text, tone?, title?}` entries with `updateDataModel`. The client removes them. |
| Application frame with navigation | `AppShell` with `topBar` (`TopBar`), `sidebar` (`Sidebar`) and `content` | Bind `Sidebar.items` and use `navigateAction`. |
| Board, calendar, chart, metrics | `Kanban`, `Calendar`, `Chart`, `Stat` | See `references/components.md`. |

A toast:

```json a-2-ui
[
  { "version": "1.0", "createSurface": {"surfaceId": "toasts", "catalogId": "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"} },
  { "version": "1.0", "updateComponents": { "surfaceId": "toasts", "components": [
    {"id": "root", "component": "Toaster", "items": {"@path": "/toasts"}}
  ] } },
  {
    "version": "1.0",
    "updateDataModel": {
      "surfaceId": "toasts",
      "path": "/toasts",
      "value": [{"id": 1, "text": "Order A-001 saved.", "tone": "success"}]
    }
  }
]
```

A modal dialog the agent opens (answer `closeDialog` with `deleteSurface`):

```json a-2-ui
[
  { "version": "1.0", "createSurface": {"surfaceId": "confirm", "catalogId": "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"} },
  { "version": "1.0", "updateComponents": { "surfaceId": "confirm", "components": [
    {
      "id": "root",
      "component": "Window",
      "title": "Delete order A-001?",
      "modal": true,
      "child": "body",
      "closeAction": {"event": {"name": "closeDialog"}}
    },
    {"id": "body", "component": "Column", "children": ["text", "delete"]},
    {"id": "text", "component": "Text", "text": "The order will be removed."},
    {
      "id": "delete",
      "component": "Button",
      "variant": "primary",
      "child": "deleteLabel",
      "action": {"event": {"name": "deleteOrder", "context": {"orderId": "A-001"}}}
    },
    {"id": "deleteLabel", "component": "Text", "text": "Delete"}
  ] } }
]
```

An app shell with navigation. An AppShell is always the `root` of its surface; TopBar and Sidebar stand only directly in an AppShell (`UNALLOWED_PARENT` otherwise):

```json a-2-ui
[
  { "version": "1.0", "createSurface": {"surfaceId": "shell", "catalogId": "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"} },
  { "version": "1.0", "updateComponents": { "surfaceId": "shell", "components": [
    {"id": "root", "component": "AppShell", "topBar": "bar", "sidebar": "nav", "content": "main"},
    {"id": "bar", "component": "TopBar", "title": "Orders"},
    {
      "id": "nav",
      "component": "Sidebar",
      "items": {"@path": "/nav"},
      "navigateAction": {"event": {"name": "navigate", "context": {"to": {"@path": "id"}}}}
    },
    {"id": "main", "component": "Text", "text": "Pick a section."}
  ] } },
  {
    "version": "1.0",
    "updateDataModel": {
      "surfaceId": "shell",
      "path": "/nav",
      "value": [{"id": "home", "label": "Home"}, {"id": "orders", "label": "Orders"}]
    }
  }
]
```

## Common mistakes

Each wrong snippet below is what `pnpm a2ui:validate` reports with the code in its fence label. Each right snippet validates cleanly.

### 1. Literal collection with item actions (C2, R13)

Item actions (`Table.rowAction`, `Kanban.openAction`, `Calendar.openAction`, `Sidebar.navigateAction`, ...) resolve relative paths against the clicked item. That works only when the collection is bound to a path.

Wrong:

```json a-2-ui-wrong COLLECTION_ACTION_LITERAL
[
  { "version": "1.0", "createSurface": {"surfaceId": "nav", "catalogId": "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"} },
  { "version": "1.0", "updateComponents": { "surfaceId": "nav", "components": [
    {"id": "root", "component": "AppShell", "sidebar": "nav", "content": "main"},
    {"id": "main", "component": "Text", "text": "Pick a section."},
    {
      "id": "nav",
      "component": "Sidebar",
      "items": [{"id": "home", "label": "Home"}],
      "navigateAction": {"event": {"name": "navigate", "context": {"to": {"@path": "id"}}}}
    }
  ] } }
]
```

Right: put the list into the data model and bind it.

```json a-2-ui
[
  { "version": "1.0", "createSurface": {"surfaceId": "nav", "catalogId": "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"} },
  { "version": "1.0", "updateComponents": { "surfaceId": "nav", "components": [
    {"id": "root", "component": "AppShell", "sidebar": "nav", "content": "main"},
    {"id": "main", "component": "Text", "text": "Pick a section."},
    {
      "id": "nav",
      "component": "Sidebar",
      "items": {"@path": "/nav"},
      "navigateAction": {"event": {"name": "navigate", "context": {"to": {"@path": "id"}}}}
    }
  ] } },
  { "version": "1.0", "updateDataModel": {"surfaceId": "nav", "path": "/nav", "value": [{"id": "home", "label": "Home"}]} }
]
```

### 2. Unbound output (C1)

Inputs write what the user does into their bound prop (`value`, `selection`, `query`, `open`, ...). A literal value is never written anywhere, so an action cannot read it.

Wrong:

```json a-2-ui-wrong OUTPUT_PROP_LITERAL
[
  { "version": "1.0", "createSurface": {"surfaceId": "profile", "catalogId": "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"} },
  { "version": "1.0", "updateComponents": { "surfaceId": "profile", "components": [
    {"id": "root", "component": "TextField", "label": "Name", "value": "Jana"}
  ] } }
]
```

Right:

```json a-2-ui
[
  { "version": "1.0", "createSurface": {"surfaceId": "profile", "catalogId": "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"} },
  { "version": "1.0", "updateComponents": { "surfaceId": "profile", "components": [
    {"id": "root", "component": "Column", "children": ["name", "save"]},
    {"id": "name", "component": "TextField", "label": "Name", "value": {"@path": "/profile/name"}},
    {
      "id": "save",
      "component": "Button",
      "child": "saveLabel",
      "action": {"event": {"name": "saveProfile", "context": {"name": {"@path": "/profile/name"}}}}
    },
    {"id": "saveLabel", "component": "Text", "text": "Save"}
  ] } },
  {
    "version": "1.0",
    "updateDataModel": {"surfaceId": "profile", "path": "/profile", "value": {"name": "Jana"}}
  }
]
```

### 3. Date and time without an offset (D17)

Dates are ISO 8601 strings: `YYYY-MM-DD` for a date, `HH:mm` for a time, local time with an offset for both, `""` for empty.

Wrong:

```json a-2-ui-wrong DATE_WITHOUT_OFFSET
[
  { "version": "1.0", "createSurface": {"surfaceId": "meeting", "catalogId": "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"} },
  { "version": "1.0", "updateComponents": { "surfaceId": "meeting", "components": [
    {
      "id": "root",
      "component": "DateTimeInput",
      "label": "Meeting",
      "enableDate": true,
      "enableTime": true,
      "value": {"@path": "/meeting"}
    }
  ] } },
  {
    "version": "1.0",
    "updateDataModel": {"surfaceId": "meeting", "path": "/meeting", "value": "2026-10-16T14:30:00"}
  }
]
```

Right:

```json a-2-ui
[
  { "version": "1.0", "createSurface": {"surfaceId": "meeting", "catalogId": "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"} },
  { "version": "1.0", "updateComponents": { "surfaceId": "meeting", "components": [
    {
      "id": "root",
      "component": "DateTimeInput",
      "label": "Meeting",
      "enableDate": true,
      "enableTime": true,
      "value": {"@path": "/meeting"}
    }
  ] } },
  { "version": "1.0", "updateDataModel": {"surfaceId": "meeting", "path": "/meeting", "value": "2026-10-16T14:30:00+02:00"} }
]
```

### 4. Setting the locale from the agent (D28)

The theme belongs to the client. The language is the client's until the agent sets it: TopBar `locale` is a `{"@path"}` binding only, never a literal. Write `"cs"` or `"en"` to that path to switch the client without `localeChangeAction`; other values are ignored. When the user picks a language in the toggle, the new language is written there and `localeChangeAction` fires; read the locale with `getLocale` and resend your texts in that language.

Wrong:

```json a-2-ui-wrong INVALID_VALUE
[
  { "version": "1.0", "createSurface": {"surfaceId": "top", "catalogId": "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"} },
  { "version": "1.0", "updateComponents": { "surfaceId": "top", "components": [
    {"id": "root", "component": "AppShell", "topBar": "bar", "content": "main"},
    {"id": "main", "component": "Text", "text": "Orders"},
    {"id": "bar", "component": "TopBar", "title": "Orders", "locale": "en"}
  ] } }
]
```

Right:

```json a-2-ui
[
  { "version": "1.0", "createSurface": {"surfaceId": "top", "catalogId": "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"} },
  { "version": "1.0", "updateComponents": { "surfaceId": "top", "components": [
    {"id": "root", "component": "AppShell", "topBar": "bar", "content": "main"},
    {"id": "main", "component": "Text", "text": "Orders"},
    {
      "id": "bar",
      "component": "TopBar",
      "title": "Orders",
      "showLocaleToggle": true,
      "locale": {"@path": "/ui/locale"},
      "localeChangeAction": {
        "event": {
          "name": "localeChanged",
          "context": {"locale": {"@call": "getLocale"}}
        }
      }
    }
  ] } },
  { "version": "1.0", "updateDataModel": {"surfaceId": "top", "path": "/ui/locale", "value": "en"} }
]
```

### 5. Form dataPath and errors

`dataPath` is a literal JSON Pointer string, not a binding. `errors` is a binding to an object keyed by the absolute pointer of each field value. The inputs stay separate components bound under `dataPath`.

Wrong:

```json a-2-ui-wrong INVALID_VALUE
[
  { "version": "1.0", "createSurface": {"surfaceId": "customer", "catalogId": "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"} },
  { "version": "1.0", "updateComponents": { "surfaceId": "customer", "components": [
    {
      "id": "root",
      "component": "Form",
      "dataPath": {"@path": "/customer"},
      "rows": [{"items": [{"child": "email"}]}]
    },
    {
      "id": "email",
      "component": "TextField",
      "label": "E-mail",
      "value": {"@path": "/customer/email"}
    }
  ] } }
]
```

Right:

```json a-2-ui
[
  { "version": "1.0", "createSurface": {"surfaceId": "customer", "catalogId": "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"} },
  { "version": "1.0", "updateComponents": { "surfaceId": "customer", "components": [
    {
      "id": "root",
      "component": "Form",
      "dataPath": "/customer",
      "errors": {"@path": "/customerErrors"},
      "rows": [{"items": [{"child": "email"}]}],
      "footer": [{"child": "submit"}]
    },
    {
      "id": "email",
      "component": "TextField",
      "label": "E-mail",
      "value": {"@path": "/customer/email"}
    },
    {
      "id": "submit",
      "component": "Button",
      "variant": "primary",
      "formRole": "submit",
      "child": "submitLabel",
      "action": {"event": {"name": "saveCustomer"}}
    },
    {"id": "submitLabel", "component": "Text", "text": "Save"}
  ] } },
  {
    "version": "1.0",
    "updateDataModel": {
      "surfaceId": "customer",
      "path": "/",
      "value": {"customer": {"email": "jana@example.com"}, "customerErrors": {}}
    }
  }
]
```

The submit action then carries `{"data": {"email": "..."}}`. To show a server error, write `{"/customer/email": "Already registered."}` to `/customerErrors`. Write `{}` to clear it.

### 6. No component with the id root

Every surface needs exactly one component with the id `root`. Wrap several top-level components in a `Column`.

Wrong:

```json a-2-ui-wrong MISSING_ROOT
[
  { "version": "1.0", "createSurface": {"surfaceId": "hello", "catalogId": "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"} },
  { "version": "1.0", "updateComponents": { "surfaceId": "hello", "components": [
    {"id": "title", "component": "Text", "text": "Hello"}
  ] } }
]
```

Right:

```json a-2-ui
[
  { "version": "1.0", "createSurface": {"surfaceId": "hello", "catalogId": "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"} },
  { "version": "1.0", "updateComponents": { "surfaceId": "hello", "components": [
    {"id": "root", "component": "Column", "children": ["title", "body"]},
    {"id": "title", "component": "Text", "text": "## Hello"},
    {"id": "body", "component": "Text", "text": "Three orders wait for approval."}
  ] } }
]
```

### 7. Sending only the changed props in updateComponents

`updateComponents` replaces a component with the same id as a whole. It does not merge props. Resend every prop you want to keep. To change only values, change the data model instead.

Wrong (the Button loses its `child` and `action`):

```json a-2-ui-wrong MISSING_REQUIRED_PROP
[
  { "version": "1.0", "createSurface": {"surfaceId": "save", "catalogId": "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"} },
  { "version": "1.0", "updateComponents": { "surfaceId": "save", "components": [
    {"id": "root", "component": "Button", "child": "label", "action": {"event": {"name": "save"}}},
    {"id": "label", "component": "Text", "text": "Save"}
  ] } },
  { "version": "1.0", "updateComponents": { "surfaceId": "save", "components": [
    {"id": "root", "component": "Button", "variant": "primary"}
  ] } }
]
```

Right:

```json a-2-ui
[
  { "version": "1.0", "createSurface": {"surfaceId": "save", "catalogId": "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"} },
  { "version": "1.0", "updateComponents": { "surfaceId": "save", "components": [
    {"id": "root", "component": "Button", "child": "label", "action": {"event": {"name": "save"}}},
    {"id": "label", "component": "Text", "text": "Save"}
  ] } },
  { "version": "1.0", "updateComponents": { "surfaceId": "save", "components": [
    {
      "id": "root",
      "component": "Button",
      "variant": "primary",
      "child": "label",
      "action": {"event": {"name": "save"}}
    }
  ] } }
]
```

### 8. Modal without a trigger (D23)

A `Modal` opens only from its `trigger` button. For a dialog you open yourself, use `Window` with `"modal": true` (see "Choosing components").

Wrong:

```json a-2-ui-wrong MODAL_WITHOUT_TRIGGER
[
  { "version": "1.0", "createSurface": {"surfaceId": "dialog", "catalogId": "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"} },
  { "version": "1.0", "updateComponents": { "surfaceId": "dialog", "components": [
    {"id": "root", "component": "Modal", "content": "text"},
    {"id": "text", "component": "Text", "text": "Saved."}
  ] } }
]
```

Right (a Modal the user opens with its trigger button):

```json a-2-ui
[
  { "version": "1.0", "createSurface": {"surfaceId": "dialog", "catalogId": "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"} },
  { "version": "1.0", "updateComponents": { "surfaceId": "dialog", "components": [
    {"id": "root", "component": "Modal", "trigger": "open", "content": "text"},
    {"id": "open", "component": "Button", "child": "openLabel", "action": {"event": {"name": "openDialog"}}},
    {"id": "openLabel", "component": "Text", "text": "Show details"},
    {"id": "text", "component": "Text", "text": "Saved."}
  ] } }
]
```

## Before you send

Run `pnpm a2ui:validate <file.json>` on every batch. Exit code 0 means no errors. Treat warnings as bugs too: each one names a JSON Pointer, the rule (C1, C2, D17, D23) and a fix hint.
