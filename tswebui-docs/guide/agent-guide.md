# Agent guide: using the TSWebUI catalog

This guide shows an agent (an LLM or a hand-written server) how to drive a TSWebUI-a2ui client. It covers only what differs from or extends the official A2UI 1.0 protocol. The binding sources are [decisions.md](../plan/decisions.md) (D1–D38), [catalog.md](../plan/catalog.md) (components C01–C48, props) and [architecture.md](../plan/architecture.md). When this guide and those documents disagree, the documents win.

Every example fenced as `json a2ui` is a batch of server messages. Every example fenced as `json a2ui-client` is one message the client sends back. The test `docs/guide/docs.test.ts` validates all of them against the committed catalog snapshot, so they are safe to copy.

## 1. Overview and createSurface

- Protocol: official A2UI 1.0 (D1, D19). Send `"version": "1.0"` on every message. The client refuses any other version.
- catalogId: `https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json` (D22). Put it in `createSurface.catalogId`.
- The catalog is a superset of the official basic catalog (D9, D20). Basic components keep their names and props. A payload valid against the basic catalog stays valid against ours.
- Unknown props are invalid: every component schema forbids extra properties.

Where to read the catalog:

| What | Demo server route | Committed snapshot |
|---|---|---|
| JSON Schema of all components and functions | `GET /catalogs/tswebui/v1/catalog.json` | `packages/catalog/catalogs/tswebui/v1/catalog.json` |
| Plain-text rules for LLM prompts | `GET /catalogs/tswebui/v1/rules.txt` | `packages/catalog/catalogs/tswebui/v1/rules.txt` |
| Examples per component | `GET /catalogs/tswebui/v1/examples/index.json` | `packages/catalog/catalogs/tswebui/v1/examples/` |

The examples folder holds a `minimal.json` and a `full.json` for every component. `full.json` uses every prop, so it is the best reference for exact shapes.

A minimal surface is one `createSurface` with its first `components`, one of them with the id `root`, and its `dataModel`.

```json a2ui
[
  {
    "version": "1.0",
    "createSurface": {
      "surfaceId": "hello",
      "catalogId": "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json",
      "components": [
        { "id": "root", "component": "Column", "children": ["title", "body"] },
        { "id": "title", "component": "Text", "text": "## Orders" },
        { "id": "body", "component": "Text", "text": { "@path": "/summary" } }
      ],
      "dataModel": { "summary": "Three orders wait for approval." }
    }
  }
]
```

Later changes use `updateComponents` and `updateDataModel`. The examples below also send the first content that way, which is equally valid.

### Mixing catalogs

The client supports this catalog and the official basic one, and one surface may use both. A component belongs to the catalog it names in `@catalogId`, else to the surface's `catalogId`. A function call belongs to the catalog it names in `catalogId`, else to the surface's, whatever component or call it is in. Only the calls inside a `formatString` template (`${…}`) run in the catalog of that `formatString`.

There is no fallback. On a surface created without `catalogId`, every component and every function call names its own.

The schema of its catalog decides which props a component has: a basic `Text` has no `align`.

```json a2ui
[
  {
    "version": "1.0",
    "createSurface": {
      "surfaceId": "mixed",
      "catalogId": "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json",
      "components": [
        { "id": "root", "component": "Column", "children": ["title", "state"] },
        {
          "id": "title",
          "component": "Text",
          "@catalogId": "https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json",
          "text": "Order 1042"
        },
        { "id": "state", "component": "Badge", "text": "Paid" }
      ]
    }
  }
]
```

## 2. Binding outputs (C1)

Rule C1 ([architecture.md §4.6](../plan/architecture.md)): anything a component produces that must outlive one event (a typed value, selected rows, a table query, uploaded files) is written to a two-way bound prop. Input components write to their bound `value` path immediately, but only locally. The data reaches the agent through the context of an action, which reads the path with `{"@path": ...}`.

```json a2ui
[
  {
    "version": "1.0",
    "createSurface": {
      "surfaceId": "profile",
      "catalogId": "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"
    }
  },
  {
    "version": "1.0",
    "updateComponents": {
      "surfaceId": "profile",
      "components": [
        { "id": "root", "component": "Column", "children": ["name", "save"] },
        {
          "id": "name",
          "component": "TextField",
          "label": "Name",
          "value": { "@path": "/profile/name" }
        },
        {
          "id": "save",
          "component": "Button",
          "variant": "primary",
          "child": "saveLabel",
          "action": {
            "event": { "name": "saveProfile", "context": { "name": { "@path": "/profile/name" } } }
          }
        },
        { "id": "saveLabel", "component": "Text", "text": "Save" }
      ]
    }
  },
  {
    "version": "1.0",
    "updateDataModel": { "surfaceId": "profile", "path": "/profile", "value": { "name": "Jana" } }
  }
]
```

After the user types "Jana Nováková" and clicks Save, the agent receives the resolved context:

```json a2ui-client
{
  "version": "1.0",
  "action": {
    "name": "saveProfile",
    "surfaceId": "profile",
    "sourceComponentId": "save",
    "timestamp": "2026-10-16T14:30:00.000Z",
    "context": { "name": "Jana Nováková" }
  }
}
```

Some components add per-event keys to the context on top of the author context (catalog.md X5), for example `{query}` for a Table `queryAction` or `{rowKey, row, column}` for a Table `rowAction`. On a conflict the component key wins.

## 3. Item actions (C2)

Rule C2: actions defined for collection items (`Table.rowAction`, `Table.rowMenu`, column actions, `Kanban.moveAction` and `openAction`, `Calendar.openAction`, `Sidebar.navigateAction`) resolve their context in the item scope. A relative path such as `{"@path": "id"}` reads the clicked item, for example `/orders/rows/1/id`. This works only when the collection prop is bound to a path, not given as a literal.

```json a2ui
[
  {
    "version": "1.0",
    "createSurface": {
      "surfaceId": "orders",
      "catalogId": "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"
    }
  },
  {
    "version": "1.0",
    "updateComponents": {
      "surfaceId": "orders",
      "components": [
        {
          "id": "root",
          "component": "Table",
          "title": "Orders",
          "rowKey": "id",
          "rows": { "@path": "/orders/rows" },
          "columns": [
            { "key": "id", "title": "Code", "type": "text" },
            { "key": "customer", "title": "Customer" },
            { "key": "amount", "title": "Amount", "type": "number", "currency": "CZK" }
          ],
          "rowAction": {
            "event": {
              "name": "openOrder",
              "context": { "orderId": { "@path": "id" }, "customer": { "@path": "customer" } }
            }
          }
        }
      ]
    }
  },
  {
    "version": "1.0",
    "updateDataModel": {
      "surfaceId": "orders",
      "path": "/orders/rows",
      "value": [
        { "id": "A-001", "customer": "Acme", "amount": 1234.5 },
        { "id": "A-002", "customer": "Globex", "amount": 89.9 }
      ]
    }
  }
]
```

A click on the second row sends `"context": {"orderId": "A-002", "customer": "Globex", ...}` plus the Table keys `rowKey` and `row`.

## 4. Checks

Checks are the official A2UI `@checks` list ([architecture.md §1.10](../plan/architecture.md)): each entry has a boolean `condition` and a `message`. Inputs show the first failing message after the field was blurred once or a Form submit was attempted. A failing check on a Button disables the Button. Use the basic functions `required`, `regex`, `length`, `numeric`, `email`, `and`, `or` and `not`.

```json a2ui
[
  {
    "version": "1.0",
    "createSurface": {
      "surfaceId": "signup",
      "catalogId": "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"
    }
  },
  {
    "version": "1.0",
    "updateComponents": {
      "surfaceId": "signup",
      "components": [
        { "id": "root", "component": "Column", "children": ["login", "email", "send"] },
        {
          "id": "login",
          "component": "TextField",
          "label": "Login",
          "value": { "@path": "/signup/login" },
          "@checks": [
            {
              "condition": { "@call": "required", "args": { "value": { "@path": "/signup/login" } } },
              "message": "Enter a login."
            },
            {
              "condition": {
                "@call": "length",
                "args": { "value": { "@path": "/signup/login" }, "min": 3, "max": 20 }
              },
              "message": "Use 3 to 20 characters."
            },
            {
              "condition": {
                "@call": "regex",
                "args": { "value": { "@path": "/signup/login" }, "pattern": "^[a-z0-9_]*$" }
              },
              "message": "Use lowercase letters, digits and underscores."
            }
          ]
        },
        {
          "id": "email",
          "component": "TextField",
          "label": "E-mail",
          "value": { "@path": "/signup/email" },
          "@checks": [
            {
              "condition": { "@call": "email", "args": { "value": { "@path": "/signup/email" } } },
              "message": "Enter a valid e-mail."
            }
          ]
        },
        {
          "id": "send",
          "component": "Button",
          "variant": "primary",
          "child": "sendLabel",
          "action": {
            "event": {
              "name": "signUp",
              "context": {
                "login": { "@path": "/signup/login" },
                "email": { "@path": "/signup/email" }
              }
            }
          },
          "@checks": [
            {
              "condition": {
                "@call": "and",
                "args": {
                  "values": [
                    { "@call": "required", "args": { "value": { "@path": "/signup/login" } } },
                    { "@call": "email", "args": { "value": { "@path": "/signup/email" } } }
                  ]
                }
              },
              "message": "Fill in the login and a valid e-mail."
            }
          ]
        },
        { "id": "sendLabel", "component": "Text", "text": "Sign up" }
      ]
    }
  },
  {
    "version": "1.0",
    "updateDataModel": {
      "surfaceId": "signup",
      "path": "/signup",
      "value": { "login": "", "email": "" }
    }
  }
]
```

## 5. Form dataPath and errors

`Form` (C35, D2) is a container. The inputs stay separate components bound to the data model. The Form lays them out in `rows` (or `tabs`), puts its buttons in `footer`, and adds behaviour:

- `dataPath` is the literal root of the form data. A Button with `formRole: "submit"`, `"cancel"` or `"reset"` adds `data` (a copy of the value at `dataPath`, without `excludeFromSubmit` fields) to its action context.
- `formRole: "submit"` runs the client checks of every visible field first and dispatches nothing while one fails.
- `errors` binds an object of server errors keyed by the absolute JSON Pointer of a field value, for example `{"/customer/email": "Already registered"}`. Server errors never block a submit. An error hides once the user edits that field (D29).
- Reset is the agent's job (D29): the client dispatches the reset action and the agent answers with `updateDataModel`.

```json a2ui
[
  {
    "version": "1.0",
    "createSurface": {
      "surfaceId": "customer",
      "catalogId": "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"
    }
  },
  {
    "version": "1.0",
    "updateComponents": {
      "surfaceId": "customer",
      "components": [
        {
          "id": "root",
          "component": "Form",
          "dataPath": "/customer",
          "errors": { "@path": "/customer_errors" },
          "rows": [
            { "items": [{ "child": "first", "width": "1fr" }, { "child": "last", "width": "1fr" }] },
            { "items": [{ "child": "email" }] }
          ],
          "footer": [{ "child": "cancel", "position": "start" }, { "child": "submit" }]
        },
        {
          "id": "first",
          "component": "TextField",
          "label": "First name",
          "value": { "@path": "/customer/first" },
          "required": true
        },
        {
          "id": "last",
          "component": "TextField",
          "label": "Last name",
          "value": { "@path": "/customer/last" },
          "required": true
        },
        {
          "id": "email",
          "component": "TextField",
          "label": "E-mail",
          "value": { "@path": "/customer/email" },
          "@checks": [
            {
              "condition": { "@call": "email", "args": { "value": { "@path": "/customer/email" } } },
              "message": "Enter a valid e-mail."
            }
          ]
        },
        {
          "id": "submit",
          "component": "Button",
          "variant": "primary",
          "formRole": "submit",
          "child": "submitLabel",
          "action": { "event": { "name": "saveCustomer" } }
        },
        { "id": "submitLabel", "component": "Text", "text": "Save" },
        {
          "id": "cancel",
          "component": "Button",
          "formRole": "cancel",
          "child": "cancelLabel",
          "action": { "event": { "name": "cancelCustomer" } }
        },
        { "id": "cancelLabel", "component": "Text", "text": "Cancel" }
      ]
    }
  },
  {
    "version": "1.0",
    "updateDataModel": {
      "surfaceId": "customer",
      "path": "/",
      "value": {
        "customer": { "first": "Jana", "last": "Nováková", "email": "jana@example.com" },
        "customer_errors": {}
      }
    }
  }
]
```

On submit the client sends the form data under `data`:

```json a2ui-client
{
  "version": "1.0",
  "action": {
    "name": "saveCustomer",
    "surfaceId": "customer",
    "sourceComponentId": "submit",
    "timestamp": "2026-10-16T14:31:00.000Z",
    "context": {
      "data": { "first": "Jana", "last": "Nováková", "email": "jana@example.com" }
    }
  }
}
```

When the server rejects a value, it writes the bound `errors` object. The message appears under the e-mail field:

```json a2ui
[
  {
    "version": "1.0",
    "updateDataModel": {
      "surfaceId": "customer",
      "path": "/customer_errors",
      "value": { "/customer/email": "This e-mail is already registered." }
    }
  }
]
```

To clear the errors, write `{}` to the same path.

## 6. Table server mode (D5)

In server mode ([architecture.md §8.2](../plan/architecture.md)) the Table does not sort, filter or page locally. It writes a `TableQuery` to the two-way bound `query` and fires `queryAction`. The agent answers with the current page in `rows` and the total count after filters in `rowCount`.

- Required in server mode: `mode: "server"`, `query` (bound), `queryAction`.
- `TableQuery` is `{page, pageSize, sort, filters, search}`. `page` is 1-based, `sort` is a list of `{key, dir}`, `filters` holds the raw filter strings per column key.
- On mount with an empty `query` the Table writes the defaults and fires `queryAction` once. Leave `query` unset in the data model to get the initial page request.
- Sort, page and page size changes fire immediately, column filters after 500 ms, the global search after 300 ms. A filter or search change resets `page` to 1.

```json a2ui
[
  {
    "version": "1.0",
    "createSurface": {
      "surfaceId": "big-orders",
      "catalogId": "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"
    }
  },
  {
    "version": "1.0",
    "updateComponents": {
      "surfaceId": "big-orders",
      "components": [
        {
          "id": "root",
          "component": "Table",
          "mode": "server",
          "title": "All orders",
          "rowKey": "id",
          "rows": { "@path": "/orders/rows" },
          "rowCount": { "@path": "/orders/rowCount" },
          "query": { "@path": "/orders/query" },
          "loading": { "@path": "/orders/loading" },
          "pageSize": 20,
          "defaultSorting": [{ "key": "id", "dir": "asc" }],
          "columns": [
            { "key": "id", "title": "Code" },
            { "key": "customer", "title": "Customer" },
            { "key": "amount", "title": "Amount", "type": "number", "currency": "CZK" }
          ],
          "queryAction": {
            "event": { "name": "queryOrders", "context": { "query": { "@path": "/orders/query" } } }
          }
        }
      ]
    }
  },
  {
    "version": "1.0",
    "updateDataModel": {
      "surfaceId": "big-orders",
      "path": "/orders",
      "value": { "rows": [], "rowCount": 0, "loading": false }
    }
  }
]
```

The query action the agent receives after the user sorts by amount:

```json a2ui-client
{
  "version": "1.0",
  "action": {
    "name": "queryOrders",
    "surfaceId": "big-orders",
    "sourceComponentId": "root",
    "timestamp": "2026-10-16T14:32:00.000Z",
    "context": {
      "query": {
        "page": 1,
        "pageSize": 20,
        "sort": [{ "key": "amount", "dir": "desc" }],
        "filters": {},
        "search": ""
      }
    }
  }
}
```

The reply sends the page and the total:

```json a2ui
[
  {
    "version": "1.0",
    "updateDataModel": {
      "surfaceId": "big-orders",
      "path": "/orders/rows",
      "value": [
        { "id": "A-0815", "customer": "Acme", "amount": 98500 },
        { "id": "A-0042", "customer": "Globex", "amount": 87300 }
      ]
    }
  },
  {
    "version": "1.0",
    "updateDataModel": { "surfaceId": "big-orders", "path": "/orders/rowCount", "value": 100000 }
  }
]
```

The `table-server` demo scenario implements this contract over 100 000 rows.

## 7. Window modal instead of a Modal without a trigger (D23)

The basic `Modal` keeps its required `trigger` (D23): it opens only when the user clicks the trigger. A dialog the agent opens on its own is a `Window` with `modal: true` (C46). It shows a backdrop, traps focus and closes on Escape.

Put each window on its own surface with the `Window` as root. The window then has its own data model, and `deleteSurface` closes it. When the user closes the window (close button or Escape), the client writes `false` to a bound `open` and dispatches `closeAction`. The agent answers with `deleteSurface`.

```json a2ui
[
  {
    "version": "1.0",
    "createSurface": {
      "surfaceId": "confirm-delete",
      "catalogId": "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"
    }
  },
  {
    "version": "1.0",
    "updateComponents": {
      "surfaceId": "confirm-delete",
      "components": [
        {
          "id": "root",
          "component": "Window",
          "title": "Delete order A-001?",
          "modal": true,
          "closable": true,
          "width": 420,
          "child": "body",
          "closeAction": { "event": { "name": "closeWindow", "context": { "windowId": "confirm-delete" } } }
        },
        { "id": "body", "component": "Column", "children": ["text", "buttons"] },
        { "id": "text", "component": "Text", "text": "The order and its items will be removed." },
        { "id": "buttons", "component": "Row", "children": ["keep", "delete"] },
        {
          "id": "keep",
          "component": "Button",
          "child": "keepLabel",
          "action": { "event": { "name": "closeWindow", "context": { "windowId": "confirm-delete" } } }
        },
        { "id": "keepLabel", "component": "Text", "text": "Keep" },
        {
          "id": "delete",
          "component": "Button",
          "variant": "primary",
          "child": "deleteLabel",
          "action": { "event": { "name": "deleteOrder", "context": { "orderId": "A-001" } } }
        },
        { "id": "deleteLabel", "component": "Text", "text": "Delete" }
      ]
    }
  }
]
```

The reply to `closeWindow` or `deleteOrder`:

```json a2ui
[{ "version": "1.0", "deleteSurface": { "surfaceId": "confirm-delete" } }]
```

## 8. Locale and localeChangeAction (D28)

Theme and locale belong to the client (D7). The client supports `cs` (default) and `en`. Library strings (pagination, date pickers, dialogs) are translated by the client. Content strings (labels, titles, messages) come from the agent and are not translated.

The agent learns the locale three ways ([architecture.md §6](../plan/architecture.md)):

1. `Accept-Language` on session creation and on every message POST.
2. The client function `getLocale` in an action context: `{"@call": "getLocale"}`.
3. `TopBar.localeChangeAction`, fired after the user switches the language with the toggle (`showLocaleToggle`). The agent then resends its content in the new language (D28). `themeChangeAction` with `getTheme` works the same way for the theme.

```json a2ui
[
  {
    "version": "1.0",
    "createSurface": {
      "surfaceId": "shell",
      "catalogId": "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"
    }
  },
  {
    "version": "1.0",
    "updateComponents": {
      "surfaceId": "shell",
      "components": [
        { "id": "root", "component": "AppShell", "topBar": "bar", "content": "main" },
        {
          "id": "bar",
          "component": "TopBar",
          "title": "Objednávky",
          "showLocaleToggle": true,
          "showThemeToggle": true,
          "localeChangeAction": {
            "event": {
              "name": "localeChanged",
              "context": { "locale": { "@call": "getLocale" } }
            }
          }
        },
        { "id": "main", "component": "Text", "text": "Vítejte v přehledu objednávek." }
      ]
    }
  }
]
```

After the user switches to English the client sends `"context": {"locale": "en"}` and the agent resends the texts:

```json a2ui
[
  {
    "version": "1.0",
    "updateComponents": {
      "surfaceId": "shell",
      "components": [
        {
          "id": "bar",
          "component": "TopBar",
          "title": "Orders",
          "showLocaleToggle": true,
          "showThemeToggle": true,
          "localeChangeAction": {
            "event": {
              "name": "localeChanged",
              "context": { "locale": { "@call": "getLocale" } }
            }
          }
        },
        { "id": "main", "component": "Text", "text": "Welcome to the order overview." }
      ]
    }
  }
]
```

`updateComponents` replaces a component with the same id as a whole, so resend every prop you want to keep.

## 9. Dates with offset (D17)

Dates and times are plain ISO 8601 strings (D11, D17, rule C3, [architecture.md §4.7](../plan/architecture.md)). The format depends on the `DateTimeInput` flags:

| Flags | Value | Example |
|---|---|---|
| `enableDate` only | `YYYY-MM-DD` | `"2026-10-16"` |
| `enableTime` only | `HH:mm` (`HH:mm:ss` with seconds) | `"14:30"` |
| both | local wall time with offset | `"2026-10-16T14:30:00+02:00"` |
| empty | empty string | `""` |

Clearing a field writes `""`, never `null`. `min` and `max` use the same format as the value.

```json a2ui
[
  {
    "version": "1.0",
    "createSurface": {
      "surfaceId": "trip",
      "catalogId": "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"
    }
  },
  {
    "version": "1.0",
    "updateComponents": {
      "surfaceId": "trip",
      "components": [
        { "id": "root", "component": "Column", "children": ["meeting", "departure", "alarm", "return"] },
        {
          "id": "meeting",
          "component": "DateTimeInput",
          "label": "Meeting",
          "value": { "@path": "/trip/meeting" },
          "enableDate": true,
          "enableTime": true,
          "min": "2026-10-01T08:00:00+02:00"
        },
        {
          "id": "departure",
          "component": "DateTimeInput",
          "label": "Departure",
          "value": { "@path": "/trip/departure" },
          "enableDate": true,
          "enableTime": false,
          "max": "2026-12-31"
        },
        {
          "id": "alarm",
          "component": "DateTimeInput",
          "label": "Alarm",
          "value": { "@path": "/trip/alarm" },
          "enableDate": false,
          "enableTime": true
        },
        {
          "id": "return",
          "component": "DateTimeInput",
          "label": "Return",
          "value": { "@path": "/trip/return" },
          "enableDate": true
        }
      ]
    }
  },
  {
    "version": "1.0",
    "updateDataModel": {
      "surfaceId": "trip",
      "path": "/trip",
      "value": {
        "meeting": "2026-10-16T14:30:00+02:00",
        "departure": "2026-11-02",
        "alarm": "07:30",
        "return": ""
      }
    }
  }
]
```

## 10. Errors and self-correction

The client validates every message against the official schemas and the catalog of its surface. An invalid message is not applied. The client reports it as an `error` message and the agent can resend a corrected version.

- `VALIDATION_FAILED`: the message does not match the schema. `path` is a JSON Pointer into the failing message, `message` a short description.
- `CATALOG_NOT_SUPPORTED`: `createSurface.catalogId` names a catalog the client does not support. The supported ids are in the client capabilities (`supportedCatalogIds`), sent on session creation (D27).
- `CATALOG_NOT_FOUND`: a component or a function call names a catalog the client does not support, or names none on a surface without `catalogId`.

A surface with a status line:

```json a2ui
[
  {
    "version": "1.0",
    "createSurface": {
      "surfaceId": "status",
      "catalogId": "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"
    }
  },
  {
    "version": "1.0",
    "updateComponents": {
      "surfaceId": "status",
      "components": [{ "id": "root", "component": "Text", "text": "Loading orders…" }]
    }
  }
]
```

If the agent then sends a `Text` without `text`, the client answers:

```json a2ui-client
{
  "version": "1.0",
  "error": {
    "code": "VALIDATION_FAILED",
    "surfaceId": "status",
    "path": "/updateComponents/components/0/text",
    "message": "Text is missing the required property 'text'"
  }
}
```

The corrected resend:

```json a2ui
[
  {
    "version": "1.0",
    "updateComponents": {
      "surfaceId": "status",
      "components": [{ "id": "root", "component": "Text", "text": "3 orders loaded." }]
    }
  }
]
```

The `errors` demo scenario shows this round trip for several kinds of invalid messages.
