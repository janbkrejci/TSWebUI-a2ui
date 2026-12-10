# Changelog of the TSWebUI A2UI catalog

All notable changes to the TSWebUI catalog are documented in this file. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## Versioning

- The major version is part of the URL and of the `catalogId` (D22):
  `https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json` is catalog `v1`.
- `metadata.extensions.tswebui.version` (semver) is the version of the catalog within its major
  (architecture.md §4.1).
- Additive changes (a new component, a new optional prop, a new enum value) bump the minor or patch
  version and add an entry here. Breaking changes create `v2` with a new `catalogId`.
- Every catalog change regenerates the committed snapshot `catalogs/tswebui/v1/`
  (`pnpm catalog:build`) and updates this file in the same commit. `pnpm catalog:check` (part of
  `pnpm verify`) fails when the snapshot is out of date.
- The snapshot is published by hand with `pnpm catalog:publish` to the public user site repository
  `janbkrejci/janbkrejci.github.io`, into the folder derived from the `catalogId` URL path
  (`TSWebUI-a2ui/catalogs/tswebui/v1/`). There is no GitHub Pages workflow in this repository.
  `--dry-run` lists the changes without committing or pushing.

## [Unreleased]

### Added: a tidier side panel, reference field and image field

- AsideLayout (C54): `title`, the panel's heading in one row with the collapse button (the arrow
  lines up with it); collapsed, only the expand button shows.
- Accordion (C15): `variant` `default` (as before), `section` (headers in the type of a level-4
  Text heading, so a collapsible form section titles like a plain one) and `compact` (small dense
  headers without borders, for a folded detail inside a list item).
- Form (C35): `footerDivider` (default true); false drops the footer's top border and keeps it close
  under the content.
- Combobox (C27): the `openAction` button sits inside the trigger, left of the clear button, with
  room reserved, so the field is as wide as its neighbours. The schema is unchanged.
- ImageUpload (C32): in single mode a value is one surface, a 160 px preview with the name and the
  actions Change and Remove, in place of the drop zone and the row. Multiple mode is unchanged. New
  `file` strings `changeImage`, `removeImage`. The schema is unchanged.
- Button (C18): the `link` variant has no horizontal padding in every size, so it starts at the
  text edge. The schema is unchanged.

### Changed: chart colours and bar width

- Chart (C41): a bar is at most 48 px wide, centred in its band; the default light `--chart-1` is
  blue (then teal, orange), no longer orange. The schema is unchanged.

### Added: the form as a document

- New component AsideLayout (C54): `child` (the main area), `aside` (the panel), `asideWidth` (px,
  default 360), `breakpoint` (window width in px, default 1280, followed live), the two-way
  `collapsed` and `collapsible` (default true). From the breakpoint on the panel stands right of the
  main area, sticky with its own scroll, and collapses to a rail; below it the panel is under the
  main area at full width. A hidden aside leaves the main area alone. Neither the wrapper nor the
  main area sets overflow, so a sticky Form footer in the main area keeps sticking.
- TextField (C19): `plain` shows the label and the value as text (`data-slot="text-field-plain"`),
  read-only, still a Form member; empty shows the placeholder or an em dash, muted. `valueAction`
  makes a non-empty plain value a link that fires it with `value`.
- Combobox (C27): `openAction`, an *Open* icon button beside the trigger while a value is selected,
  fired with `value`; read-only (own or the Form's), the selected label is a link that fires it.
- Form (C35): `highlightDirtyFooter`, the footer carries `data-dirty` and a highlighted look (a
  primary top border, a tinted surface, a shadow) while the Form is dirty; works with
  `stickyFooter`.
- New string namespaces `asideLayout` (`collapse`, `expand`) and `combobox` (`open`).

### Added: one toolbar above a list

- New component Toolbar (C51): `children` (leading items), `end` (items after the search), the
  two-way `search` with `searchPlaceholder` and `searchAction` (300 ms after the last keystroke, at
  once on Enter and on clear; context `search`, the trimmed text). One row that never wraps, the
  search takes the free width; `role="toolbar"`.
- New component FilterChips (C52): `items` (a binding to `[{value, label, tone?}]`), `removeAction`
  (context `value`), `clearAction` and `clearLabel` (a "Clear all" link from two chips). Nothing
  renders without chips; Backspace/Delete on a chip's remove button removes it.
- New component Popover (C53): `label`, `icon`, `count` (a badge, the name becomes `label (count)`),
  `variant` (Button's, default `outline`), `content`, the two-way `open`, `closeAction`, `align`
  (`start`, `center`, `end`) and `width` (px, default 520, capped to the viewport). Choosing an
  option in a dropdown of a field inside it does not close it.
- Table (C36): `toolbar`, the id of a component drawn in place of the own toolbar row; a Toolbar in
  it shows the table's search (unless it has its own), appends the table's controls (Columns, the
  filter row toggle, create) after its `end`, and shows the selection bar instead of its content
  while rows are selected. `filterRowToggle` adds a *Column filters* toggle (`aria-pressed`);
  `showFilterRow` is the two-way visibility of the filter row (absent: as before); hiding the row
  clears the column filters; `filterRowAction` fires with `visible`. A `datetime` column has
  `showSeconds` (default true; false shows `16. 10. 2026 14:30`).
- A Toolbar example `listToolbar`: a Table with a Toolbar, a Popover with a condition form and
  FilterChips in its toolbar slot.
- New strings `table.columnFilters`, `table.selectedCount`, `table.clearSelection` and the
  namespace `toolbar` (`search`, `clearSearch`, `removeFilter`, `clearFilters`, `filters`).

### Changed: the selection bar

- Table (C36): while rows are selected for the bulk menu, the toolbar shows `{n} selected`, the bulk
  menu as a labelled *Bulk actions* button (still `data-slot="table-bulk-menu"`) and *Clear
  selection* instead of its content. The bulk menu left the actions column header, and the actions
  column exists only with a row menu. The own toolbar's order is title, search, Columns, the filter
  row toggle, create. The strings `table.selected` and `table.unselectAll` are removed.

### Added: account menu, collapsing search

- TopBar (C44) has the optional prop `account`: an avatar button with initials at the end of the
  bar whose menu holds the name, login and a detail line, the items, the language and theme
  choices, the company choice on a narrow window and a sign-out item after a separator. With
  `account` the standalone language and theme toggles are not drawn.
- TopBar `centerCollapse`: below 768 px the center hides behind a search icon and opens over the
  bar. `narrowHidden` lists slot children hidden below 768 px.
- TextField (C19) has the optional prop `shortcut` (`mod+k`): it focuses the field from anywhere
  and shows the chord as a hint in the empty field.
- New strings `topBar.account`, `topBar.language`, `topBar.theme`, `topBar.openSearch`,
  `topBar.closeSearch`.

### Changed: quiet connection status

- The TopBar connection status shows nothing while connecting or online (a screen-reader status
  only); reconnecting and offline show a labelled pill. `theme.system` reads "Podle systému" in
  Czech.

### Added: surfaces, tones and density

- Skin colour tokens for the surfaces of an app: `canvas` (the page background behind the work,
  default light `oklch(0.965 0 0)`, dark `oklch(0.145 0 0)`), `surface` (tables, forms, board
  columns and surface cards, light white, dark `oklch(0.205 0 0)`), `topbar` (light white, dark
  `oklch(0.18 0 0)`), each with its `-foreground`, and `divider` (the line between them, may be
  translucent). Every text on them reaches WCAG AA, also muted text and the tones; the default
  `sidebar` is `oklch(0.985 0 0)` light, `oklch(0.18 0 0)` dark.
- `shape.spacing` of a skin (3 to 6 px a step, default 4) sets `--spacing`, the one scale every
  gap and padding of the components is a multiple of.
- Card (C13) has the optional prop `variant`: `bordered` (default) or `surface`, a plain work
  surface on the page background without border or shadow. A new example `surface` shows both.

### Changed: surfaces instead of frames, denser screens

- AppShell content stands on `canvas`, TopBar on `topbar` with a `divider` line, the side panel on
  `surface`.
- Table (C36): the frame is a `surface` without a border, the rows keep their lines; a body row is
  40 px (`h-10 px-2 py-1` cells). Frozen cells are backed by `surface`.
- Kanban (C37) columns and Calendar (C38) are surfaces without a border; Kanban cards keep theirs.
- Text headings are denser: `#` 1.75em, `##` 1.5em (24 px, the page title), `###` 1.25em, `####`
  1.125em, `#####` 1em.
- Form fields: the label slot is 24 px and an empty message slot 4 px, so a field row is about
  64 px; a message grows its own row. Fields in one row stay aligned. The sticky Form footer is on
  `surface` with a `divider` line.

### Changed: the sentence of an unavailable address search

- AddressAutocomplete (C34) says that addresses cannot be searched right now and that the person may
  keep typing, instead of naming the RÚIAN service.

### Added: an icon in TextField

- TextField (C19) has the optional prop `icon`: a decorative icon inside the input at its start.
  Variant `longText` has none.

### Fixed: examples that did not show their component

- AppShell `full` has a real TopBar, Sidebar, side panel and Window. Form `full` shows all three
  footer buttons at once. The search of TopBar `full` has an icon instead of a visible label, its logo
  is visible in both themes and the example keeps the client's language.
- Avatar `full` carries its image. LineItems `full` has columns wide enough for their values. The
  series of Chart `full` have different colours. Alert `minimal` and Progress `minimal` are not empty.

### Added: the skin's logo in TopBar

- TopBar (C44) shows the logo of the client's skin instead of `logo.icon`, also without `logo`.
  `logo.imageUrl` still wins.

### Fixed: the avatar image of the Table example

- The `full` example of Table (C36) showed an avatar from a path that does not exist. The image is
  now part of the example.

### Added: composition constraints (VD10)

- Three components work in one place only and say so with `allowedParents`; a message that places
  them elsewhere is refused with `UNALLOWED_PARENT`. `Surface` is the parent of the component `root`.

  | Component | `allowedParents` | Why |
  |---|---|---|
  | AppShell (C43) | `["Surface"]` | The client recognises the application frame only by the root of a surface. |
  | TopBar (C44) | `["AppShell"]` | Its sidebar trigger and height come from the shell. |
  | Sidebar (C45) | `["AppShell"]` | Its open, collapsed and mobile state belongs to the shell. |

- No component has `allowedChildren`: every container takes any component in some of its slots.
- `a2ui:validate` reports `UNALLOWED_PARENT` and `UNALLOWED_CHILD`. A component may not be named
  `Surface`.

### Changed: the instructions describe mixed catalogs (VD9)

- `createSurface.catalogId` is not optional for a surface of this catalog: there is no default. A
  component of another supported catalog names it in `@catalogId`, a function call in `catalogId`.
- `a2ui:validate` checks a component against the catalog it names and reports a component or a call
  without a catalog as `UNKNOWN_CATALOG`.

### Fixed: `a2ui:validate` reads an inline `createSurface` (VD8)

- The `components` and `dataModel` of a `createSurface` are checked like those of `updateComponents`
  and `updateDataModel`. A later update may refer to the inline components. The catalog is unchanged.

### Added: functions of the agent in components (VD7)

- `buildCatalog(components, agentFunctions)` adds the agent's `FunctionDefinition`s to the catalog it
  advertises. The published catalog is unchanged.
- `createCatalogValidator(components, { openFunctions: true })` accepts calls of functions outside the
  catalog, which the renderer sends to the agent. The development client uses it.
- A check that calls the agent asks after the data has been still for 300 ms and never shows an answer
  from before the change. A call nobody answers does not fail the check.

### Changed: the agent may call some client functions (VD7)

- `allowedCallers` is `rendererOrAgent` for these functions, so the agent can run them with
  `callRendererFunction`:
  - `getLocale`, `getTheme` and `getTimeZone` only read the display settings.
  - `setTimeZone`: the server already decides the time zone of its users.
  - `navigate`: the client reports the new path as an action, so the agent's own guards still run.
  - `download` and `focus` finish work the agent did. `download` keeps its check of the URL scheme.
- `setLocale` and `setTheme` stay `rendererOnly`: they are the person's own preferences (D7). The 14
  basic functions stay `rendererOnly` as in the official catalog.
- The renderer enforces `allowedCallers` and `requiresUserActivation`. `openUrl` therefore runs only
  from a user's action, never from a binding or a check.

### Fixed: descriptions name `@accessibility.label`

- Button, Icon, Modal and Window descriptions name the A2UI 1.0 key `@accessibility.label`. The
  schema is unchanged.

### Removed (breaking): A2UI 0.9.1 (VD1)

- The packages read and write only A2UI 1.0. A message with another `version` is refused with
  `VALIDATION_FAILED` at `/version`.
- `catalog.json` is the A2UI 1.0 catalog, byte for byte the former `catalog-v1_0.json`, which is
  gone; `rules.txt` is its `instructions`. The catalog version moved from `x-tswebui-version` to
  `metadata.extensions.tswebui.version`.
- Removed props: Text `variant` `h1`–`h5` (write a Markdown heading in `text`), TextField
  `validationRegexp` (write a `regex` check in `@checks`) and Video `poster` (use `posterUrl`).
  TextField requires `value`.
- `createSurface.theme` is gone, and with it the Window attribution (`agentDisplayName`, `iconUrl`).
- The unprefixed forms `{"path"}`, `{"call"}`, `checks` and `accessibility` are not read any more.
- The client metadata keys are `a2uiRendererCapabilities` and `a2uiRendererDataModel`.
- `buildCatalog` and `buildRules` take no protocol version; `componentSchema` has no `v1_0` option.

### Fixed: Sidebar reads A2UI 1.0 item actions from the data model

- A Sidebar whose `items` come from the data model runs the item actions written in A2UI 1.0
  (`{"@call"}`, `{"@path"}`); before, only v0.9.x actions ran there and a click did nothing. The
  schema is unchanged.

### Changed: the examples and the agent references are A2UI 1.0 (VD2, V3)

- Every component example (`examples/minimal.json`, `examples/full.json`) is A2UI 1.0:
  `"version": "1.0"`, `{"@path"}` bindings, `{"@call"}` calls without `returnType`,
  `@accessibility` and `@checks`, no `createSurface.theme`, component ids that are Unicode
  identifiers (Alert `alert-body` is `alertBody`). The basic components take the curated 1.0
  examples. The snapshot's `examples/`, `components.md` (and its copy in the skill) and `llms.txt`
  follow; `catalog.json`, `catalog-v1_0.json`, `rules.txt` and `binding-map.json` are unchanged.
- The agent kit (`@tswebui/agent`) emits 1.0: `msg`, the toasts, the host, the blueprints
  `shellApp` and `crudResource` (its form fields are `field_<key>`) and the error replies.
  `SurfaceOptions` has no `theme`; `msg.data` without a value sends `value: null`;
  `msg.basicSurface` uses the 1.0 basic catalog; `/a2ui/capabilities` answers
  `agent_capabilities.json` under `"1.0"`. `@tswebui/react` sends its capabilities under
  `"1.0"`. `@tswebui/protocol` `PROTOCOL_VERSION_EMIT` is `"1.0"`;
  `PROTOCOL_VERSION_V0_9_1` names the reply version of a v0.9.x surface.
- `validateOutgoing` refuses a batch that mixes 1.0 with v0.9.x (dev and test).
- The agent lints (`a2ui-validate`) read `{"@path"}` bindings and hint in the surface's version.

### Removed

- The `examples/v1_0/` copies and `loadExamplesV1_0`: the examples themselves are 1.0.

### Changed (breaking in the 1.0 catalog only): basic 1.0 parity (VD6, changes D9 and D20 for 1.0)

- The basic components of `catalog-v1_0.json` have the props of the basic 1.0 catalog. A
  component whose props differ declares them with `componentSchema(props, { v1_0 })`; the 1.0
  build reads them through `schemaV1_0Of`, the v0.9.1 catalog keeps `props` (until V4).
- Text: `variant` is `caption` or `body` (default `body`). A heading is Markdown in `text`
  (`#` to `#####`, `######` renders like `#####`); a one-line heading renders exactly like the
  v0.9.1 `h1`–`h5` variant, a heading inside a longer text renders as a heading block. The React
  component still renders the v0.9.1 `variant: "h1"`–`"h5"` (until V4); a Markdown heading wins
  over `variant`.
- TextField: no `validationRegexp` (write a `regex` check in `@checks`); `value` is required and
  has no default. `placeholder` comes from the field base props as before.
- Button `child`, Card `child`, Modal `trigger` and `content`, Tabs `tabs[].child`: the basic 1.0
  `common_types.json#/$defs/Child` ref (an alias of `ComponentId`). `catalog.json` never uses it.
- Video: `posterUrl` replaces the `poster` extension.
- The 1.0 rules (`instructions`) list the 1.0 props only (no `poster` and `validationRegexp`,
  `value` required for TextField).

### Added (both catalogs, additive): basic 1.0 parity

- Video: optional `posterUrl` (DynamicString, basic 1.0); in v0.9.1 next to `poster`, and it wins
  when both are set.
- Slider: optional `steps` (integer, minimum 1, basic 1.0): the number of divisions of the range;
  the step is `(max - min) / steps` and wins over `step`.
- Icon: `name.svgPath` is a DynamicString (basic 1.0); a binding or a call is resolved, a value
  that is not a string draws nothing. A literal path is valid as before.
- Checks with a 1.0 ValidationResult: a field and the Form show the result's `message` when the
  rule has none (a rule's own `message` still wins, as conformance
  `validation_result.yaml#test_validation_result_multiple_rules_preserve_order` requires). A
  failure without any message shows the new string `form.invalidValue` (cs "Neplatná hodnota",
  en "Invalid value"), also in a Button's tooltip and description. Results of severity `warning`
  and `info` are shown after blur or a submit attempt when no error is shown (`FieldMessage.kind`
  `"warning"` or `"info"`, the warning in `text-warning`) and never block.
- 1.0 examples: every basic component has `examples/v1_0/minimal.json` and `full.json`
  (`loadExamplesV1_0`); they are not in the snapshot until V3. `toV1_0Messages` converts the
  basic 1.0 props as well (a heading variant to Markdown, `validationRegexp` to a `regex` check,
  `poster` to `posterUrl`, a missing TextField `value` to `""`).

### Fixed

- On a 1.0 surface a field with `required: true` (and the other implicit rules) was always
  invalid: the implicit rules were read as `=== true`, but on 1.0 `required` returns a
  ValidationResult. They are read through the renderer's `checkRuleFailure` now.

### Added

- The catalog in the A2UI 1.0 format (VD5, a major format change; the `catalogId` stays `v1`):
  the snapshot has `catalog-v1_0.json` next to `catalog.json`. It carries `"protocolVersion":
  "1.0"`, all 23 functions inlined as closed function definitions with `allowedCallers`
  (`rendererOnly`) and `requiresUserActivation` (`openUrl`), relative
  `common_types.json#/$defs/...` refs (dynamic values with `@path` and `@call`, children as
  `ComponentId` and `ChildList`), `$defs.anyComponent` and `$defs.anyFunction`, no `theme`, the
  rules in `instructions` and the catalog version under `metadata.extensions.tswebui.version`.
  Component, function and argument names are checked against UAX #31. It is valid against the
  official `catalog_definition.json`.
- It is built from the same component `schema.ts` files (`buildCatalog(components,
  { protocolVersion: "1.0" })`, `buildRules(components, { protocolVersion: "1.0" })`), and
  `catalog:check` guards both catalogs.
- The validators (`createCatalogValidator`, `validateOutgoing`, the agent validation context)
  choose the catalog by the message's `version`.
- `catalog.json`, `rules.txt`, `binding-map.json`, `llms.txt`, `components.md` and the examples are
  unchanged by the 1.0 build itself (`x-tswebui-version` stays 1.0.0); the basic 1.0 parity above
  adds `posterUrl`, `steps` and a dynamic `svgPath` to them.

### Changed

- Kanban: the card's move menu is portalled to `document.body` and placed fixed under its button,
  so a column's scroll area no longer clips it. A column is at least `min-h-64` tall, so a board
  with one card is not one card high.
- Combobox, ChoicePicker and MultiSelect: the option list is as wide as its options (at least the
  trigger, at most 24rem or the room on screen) instead of exactly the trigger's width.
- Table: the selection view toggle (all → selected → unselected) works in server mode too. While the view is not on all rows, `query` carries `selectionView`
  (`"selected"` or `"unselected"`) and `selectedKeys` (every selected key); the agent keeps those
  rows after filters and search, before sort and paging, and `rowCount` counts them. A query on all
  rows is unchanged. `applyTableQuery` takes an optional fifth argument `{ rowKey }` (default
  `"id"`) for the key field it matches.

### Added

- Button: optional `fieldAligned` (boolean, default false). The button gets the FieldShell's empty
  label slot above it and empty message slot below it, so in a Row next to fields (with
  `align: 'end'` or `'start'`) it lines up with their controls instead of their message slot.
- Client time zone. TopBar: optional `timeZone`, a DataBinding to the
  client's IANA time zone (e.g. `/shell/timeZone`); a server write sets the client zone (not
  persisted), an invalid value is ignored with one warning. New client functions `getTimeZone`
  (returns `string`, deps `["timeZone"]`) and `setTimeZone` (`{ timeZone }`, an invalid zone is a
  function error). Date-times follow the zone: a Table `datetime` cell holding an instant (epoch
  ms or ISO with `Z`/offset) is shown, filtered and searched in it, a Calendar marks the zone's
  today, and a DateTimeInput in date-time mode shows an instant in the zone and writes the zone's
  offset (`2026-11-20T10:00:00-05:00` in America/New_York; a wall time in a spring gap moves to
  the gap's end, one in an autumn overlap is the earlier instant). Date-only and offset-less
  wall-time values, and the date and time modes, never move. Until a zone is set the browser's
  zone applies, so the output is unchanged. Runtime: `runtime/zoned.ts` (`isTimeZone`,
  `wallParts`, `wallToInstant`, `toIsoInZone`, `wallDate`, …) and `runtime/timeZone.ts` (the
  store, `useTimeZone`); `formatDateTime`/`formatTime` take an optional `timeZone`, and the
  table-query filters, search and `applyTableQuery` an optional `{ timeZone }`.

- Button: optional `menuLabel` (DynamicString, print and PDF). With `menu`, the
  trigger shows this text and a `chevronDown` icon instead of the '…' icon (a labelled menu such as
  *Print ▾*), keeps its size instead of switching to `icon`, and is named by the text unless
  `accessibility.label` is set. Without `menu` it has no effect.

- Table: optional two-way prop `columnLayout` (saved user filters), a
  DataBinding to the visible column keys in display order (`string[]`). A bound list sets
  visibility and order: the listed keys show in that order, the others are hidden (unknown keys
  ignored, unhideable columns always shown, unshowable never); `null` or absent restores the
  columns' own `visible` flags and declared order; any other value is ignored. Every user change
  of visibility (column selector) or order (header moves) writes the new list (the visible data
  keys in display order); nothing is written on mount or when the bound value changes. Listed
  as a C1 output of the agent lint next to `selection` and `query`.

- LineItems (C50): a new component, editable line items of a document
  inside a Form. Props `label`, `value` (a DataBinding to an array of row objects; every change
  writes the whole array), `columns` (`key`, `title`, `type` of `text`, `number` with `valueKind`
  `number` or `decimal` and `scale`, `money` (`{amount, currency}` as MoneyField), `select`,
  `combobox` with `searchAction` and `minQueryLength`, `date`, `readonly` with `format`; plus
  `width`, `required`, `min`, `max`, `currency`, `options`, `align`), `newRow`, `minRows`,
  `maxRows`, `reorderable`, `addLabel`, `changeAction` (context `op` `cell` with `rowIndex`, `key`,
  `value`; `add` and `remove` with `rowIndex`; `move` with `from` and `rowIndex`) and the field base
  props `required` (at least one row), `disabled`, `readOnly`, `hint`, `error`, `hideLabel`,
  `excludeFromSubmit` with `checks`. Every cell registers with the Form at its JSON Pointer
  (`/form/lines/2/qty`), so cell checks block a submit and an errors map entry shows at the cell.
  Rows are added (button, Enter on the last row), removed and moved (drag and drop within the
  grid, Alt+Arrow); `role="grid"` with Arrow, Tab and Escape keys. New string namespace `lineItems`
  (cs and en). Form treats it as a field frame component; it is listed in the C1 output props of
  the agent lint.

- Table: a `badge` cell whose value is an array of strings renders one Badge per element (each toned
  by `toneMap` / `defaultTone`) in a wrapping row; an empty array renders nothing (the linked
  records of a multi-reference). In client mode such a cell sorts, filters and
  searches as its elements joined with `", "`, and its shown text is the same joined text.
- MoneyField (C49): a new component, an exact decimal amount with a
  currency picker. Props `label`, `value` (a DataBinding to `{amount, currency}`: `amount` the
  canonical decimal string with exactly `scale` fraction digits, `"1234.50"`, `currency` an ISO 4217
  code; `null` while the amount is empty), `scale` (0–6, default 2), `currencies` (ISO codes; with
  one code no picker), `defaultCurrency`, `min`, `max` (compared exactly), `selectAllOnFocus` and
  the field base props with `checks`. The amount input is the NumberField decimal mode (shared
  `NumberField/useNumberInput.ts`); picking a currency with an amount writes and commits, with an
  empty amount it only changes the selection. Blurred, the amount shows with the locale's currency
  symbol (cs `1 234,50 Kč`, en `CZK 1,234.50`), an exception to D34 for this component only. New
  string namespace `money` (`currency`, `currencyFor`, `invalidAmount`, cs and en). Form treats it
  as a field frame component; it is listed in the C1 output props of the agent lint.
- NumberField: optional props `valueKind` (`number` default, or `decimal`) and `scale` (0–6,
  default 2, only for `decimal`). In decimal mode the field writes an exact
  decimal string (`"1234.50"`) instead of a JS number; parsing, rounding (half-up), formatting,
  expressions (`0.1 + 0.2` → `"0.30"`) and the `min`/`max` check never use floating point.
  `number-input.ts` gains `parseLocaleDecimal`, `formatLocaleDecimal`, `formatDecimalCurrency`,
  `evaluateDecimal`, `parseDecimalFieldInput`, `normalizeDecimal`, `compareDecimal`; its
  `evaluateMath` runs on a shared shunting-yard core (results unchanged). `runtime/format.ts`
  exports `parseNumberParts` (the digit strings of a locale number; `parseNumberInput` is built on
  it, unchanged) and `numberSeparators`; `schema/common` exports `MAX_DECIMAL_SCALE` (6) and
  `DEFAULT_DECIMAL_SCALE` (2), shared by both schemas. Number mode is unchanged.
- TableMenuItem: optional `confirmation`, the Button `ConfirmationSchema` (title,
  text, buttons), now shared from `schema/common` together with `BUTTON_VARIANTS` and re-exported
  from `Button/schema` under the same names. A `rowMenu` or `bulkMenu` item with it opens the
  confirmation dialog; `rowMenuAction` / `bulkAction` is dispatched on confirm with the row or the
  selection captured when the item was chosen, a button without `confirm` dispatches only its own
  `action`, Cancel and Escape dispatch nothing. Items without it dispatch at once, as before.
  RelationshipPicker's `table.rowMenu` / `table.bulkMenu` items (the mirrored `PickerTableMenuItem`)
  take the same optional `confirmation`.
- Table: optional prop `searchPlaceholder`, the placeholder and the
  accessible name of the global search input; without it the library text `Search...`.
- TableColumn: optional prop `grow` (default `false`). The first growing
  column takes the width the other columns leave free, its `width` is then its minimum; a pinned
  column keeps its width, and a resize by the user fixes the width again. RelationshipPicker `columns`
  take it too (they mirror TableColumn).
- Table: a body cell of type text, code, badge, number, date or datetime carries its shown text as
  a `title` tooltip, so a truncated value can be read on hover. Empty,
  template and copy-only cells have none.
- NumberField: optional prop `grouping` (default `true`). `false` shows
  the blurred value without thousands separators (`1234`, not `1 234`), e.g. for an id;
  `runtime/format.ts` `formatNumber` takes an optional `grouping` argument (default `true`).
- Form: optional prop `dirtyAction`. The action fires when the Form
  turns dirty: with `dirty` bound right after the Form writes `true` to it (once per false→true
  cycle, re-armed by a server `false`), without it once on the first edit. It fires before the
  field commits, and never in a readOnly or disabled Form.

- Form: optional props `stickyFooter` and `leaveGuard`. `stickyFooter`
  (default `false`) keeps the footer stuck to the bottom edge of the nearest scrolling container
  (the AppShell content, a Window); no effect with `fill`. `leaveGuard` (default `false`) adds a
  `beforeunload` listener while the Form is dirty and not readOnly (the bound `dirty` value, else
  the first edit) and removes it when `dirty` is cleared or the Form unmounts. The renderer's form
  store now notifies `subscribe` once when an unbound Form's local dirty flag first turns true.
- Button: optional prop `menu`: items `{label, icon?, action, tone?
  ('default' | 'danger'), confirmation?, disabled?, disabledReason?}`. The Button becomes a "…"
  trigger (accessible name from the new `button` string `moreActions`, cs and en) of a dropdown
  menu; `child` is not rendered and `action`, `confirmation`, `formRole` and `shortcut` are
  ignored (`child` and `action` stay required for the basic-catalog superset). An item with a
  `confirmation` opens the Button's confirmation dialog and dispatches only on confirm.
- Button: optional prop `disabledReason` (Dynamic string): shown while
  the Button is blocked, in its tooltip on hover and on focus, and linked through
  `aria-describedby`. A failing check message wins.
- Kanban: server-paged columns. A column may carry `total` (a number, or a
  string such as "1000+", shown in the heading pill instead of the shown-card count) and `more`
  (draw "Load more" under its cards); further column keys are kept (`additionalProperties: true`)
  so a bound `columns` can carry a paging cursor. New props `moreAction` (context `column` added,
  relative paths resolve against the column; the button is disabled while in flight) and
  `moreText`. `cards` may also be an object of card arrays (pages), shown in key order; a card's
  scope is then `<cards>/<page>/<index>`. New `kanban` string `more` (cs and en).
- Calendar: optional props `dayTotals` (day → number of events on the server; the month view's
  "+N" counts every event of the total it does not draw) and `moreAction` (fired by "+N" with
  `date` added, instead of the client's own list of the day).
- Table: optional server-mode prop `rowCountCapped` (Dynamic boolean, default `false`) :
  `rowCount` is a lower bound, the server counted only up to it. The pager shows
  "Page n of m+" and, where the selection count is not shown, "10 000+ rows" (the count formatted
  by the locale); Next stays enabled past the counted pages, Last is disabled and a page past
  `rowCount` is never clamped. New `table` strings `pageOfMore` and `rowsMore` (cs and en).
- Form: optional prop `maxWidth` (a number of pixels or a CSS length string):
  caps the Form's width, start-aligned; absent means the full width of the parent, as before.
  The `full` example sets 960.
- `navigate`: `args.path` may also be a `{path}` binding, so a template item can
  navigate to its own path. A literal must still start with `/`; a binding that resolves to
  anything else is a function error at run time.
- TopBar: optional two-way prop `locale` (a `{path}` binding, `"cs"` or `"en"`):
  a server write switches the client language through the locale store without
  firing `localeChangeAction`; a change in the built-in toggle writes the new language to the path
  and then fires `localeChangeAction`. Other values are ignored (one console warning for a
  non-empty one). It works without the toggle too. The `full` example binds it to `/app/locale`.
  Amends D7.
- AppShell: optional props `sidePanel`, `sidePanelOpen` (2W, default shown) and `sidePanelWidth`
  (2W CSS length, default `24rem`): a right side panel next to the content,
  for example an agent chat. It is an `aside` landmark outside `main` with a close button; when
  closed it stays mounted and hidden. On desktop it is in flow, so the content narrows, and a
  resize separator on its left edge changes the width by dragging (written once on release) or
  with the keys (←/→ 16 px, Shift 64 px, Home/End), clamped to 240–720 px; a user resize writes
  `"<n>px"` to a bound `sidePanelWidth`, a user close writes `false` to a bound `sidePanelOpen`.
  Below `mobileBreakpoint` the panel is a fixed overlay with a backdrop, closed by a backdrop
  click or by Escape through the overlay Escape stack. Breakpoint crossings do not change the
  open state. New string namespace `appShell` (`sidePanel`, `resizePanel`, `closePanel`, cs and
  en). The `full` example shows the panel bound to `/ui/agentOpen` and `/ui/agentWidth`.
- Table: column types `badge`, `code`, `avatar`, `progress` and column props `toneMap`
  `{value: Tone}`, `defaultTone`. `badge` shows the value as a soft Badge (the
  Badge primitive and classes) toned by `toneMap`, else `defaultTone` (default `neutral`); `code`
  is a monospace `<code>`; `avatar` is the Avatar (C47, `sm`): an image for a URL (http(s),
  `blob:`, `data:image/`, `/`, `./`, `../`) with the column title as alt, otherwise initials plus
  the visible name; `progress` is the Progress bar (C48, fraction 0..1, clamped, tolerant number
  parsing) labelled by the column title, with a visible locale percent. Empty cells render
  nothing. badge, code and avatar filter and search as text, badge and code sort as text,
  progress sorts and filters as a number; an avatar column is never sortable. New export
  `QUERY_COLUMN_TYPES` (column type → table-query type) for server-mode queries. The `full`
  example uses all four types. RelationshipPicker `columns` accept the same types and props
  (its column schema mirrors Table's).
- Table: optional prop `rowActions` `[{icon, label, tone?, action}]`: icon
  buttons in a trailing column pinned to the right (sticky). `label` is the accessible name and
  the tooltip. A click (or Enter on a focused button) fires the item's `action` in the row item
  scope with `key` (the row key) and `row` added to the context, and does not fire `rowAction`. An
  empty array adds no column. The column cannot be moved or hidden and is never frozen on the
  left. New string `table.rowActions`. The `full` example uses it.
- Tabs: optional props `dropGroups` (dnd groups) and `dropAction`: a tab
  title accepts an item dragged from a `dnd` Column of one of the groups, highlights while it can,
  and on drop fires `dropAction` with `{item, from, fromIndex, tab}` (`tab` indexes the full tabs
  array). The drop does not select the tab; a Tabs inside a dnd Column owns the gesture on its
  titles. Both props are needed; either alone changes nothing. The `full` example sets them.
- Column: optional prop `dnd {group, moveAction?, emptyText?}`. Columns with
  the same `group` are lists: every id-listed child gets a focusable grip to drag it by (template
  children do not). A drop fires the target's `moveAction` with `{item, from, fromIndex, to,
  index}`, Alt+ArrowUp/ArrowDown on a grip the source's with `{item, from, fromIndex, dir}`. In
  nested Columns the innermost one of the drag's group owns the gesture (one action per gesture).
  Nothing moves locally; an empty Column shows `emptyText` and accepts drops. New string
  namespace `dnd`.
- Client functions `download` and `focus`, both returning nothing and used as
  `action.functionCall`. `download {filename, content | url, mimeType?}` saves `content` as a file
  (default `text/plain;charset=utf-8`) or downloads `url` (http(s), relative, `blob:`, `data:`)
  under `filename`. `focus {componentId}` moves the focus to the field input of that component on
  the same surface and selects its text; an unknown id is ignored.
- Button: optional prop `shortcut` (e.g. `mod+k`, `mod` is Ctrl or Cmd). A keydown anywhere in the
  document runs the button's action like a click, except while the button is disabled, loading,
  hidden or under an open modal. The shortcut is shown in the tooltip and in `aria-keyshortcuts`.
- The snapshot `catalogs/tswebui/v1/` also contains the generated LLM index `llms.txt` and the
  generated component reference `components.md` for LLM agents. They are published
  with the catalog. The catalog definition (`catalog.json`, `rules.txt`, `binding-map.json`,
  `examples/`) does not change.
- Kanban: cards can be reordered within a column. The `moveAction` context gains `index`, the
  0-based position the card should take among the shown cards of the target column, counted
  without the moved card. A drop takes the position under the pointer (a line marks it); a move to
  another column through the move menu or Alt+ArrowLeft/ArrowRight appends at the end; the new
  menu items "Move up"/"Move down" and Alt+ArrowUp/ArrowDown move the card one position within its
  column (`from` equals `to`). The optimistic display places the card at `index`. Additive:
  servers that ignore `index` keep working.
- Calendar: week and day views. New optional props `view` (`"month" | "week" | "day"`, default
  `"month"`, two-way when bound, switched by a Month/Week/Day switcher in the header) and `date`
  (`YYYY-MM-DD` anchor of the week and day views, two-way when bound). Events gain optional
  `start` and `end` (`HH:MM`); events without `start` are all-day. The week (Monday–Sunday) and day
  views show an all-day row and an hourly time grid with timed events placed by start and end.
  Prev/next move by one month, week or day. The `navigateAction` context gains `view`, `date`,
  `from` and `to` (the shown range, inclusive) and is also fired by the view switcher; a click on
  an hour slot adds `time` (`HH:00`) to the `createAction` context. Additive: `month` keeps its
  meaning and servers that ignore the new keys keep working.
- Optional prop `uploadUrl` on FileUpload and ImageUpload (default `/api/uploads`) and optional
  prop `ruianUrl` on AddressAutocomplete (default `/api/ruian`). The agent now sends these service
  URLs; a relative path is resolved against the agent server, an absolute URL is used as is. The
  client no longer reads `VITE_UPLOAD_URL` or `VITE_RUIAN_URL` (D43, supersedes the client-only
  upload URL of D27).
- Client function `navigate` (`{call: "navigate", args: {path}}`, returns nothing, D43): the client
  pushes `path` (below the app's base) to the browser history and sends the action `navigate`
  with `context.path` to the AppShell surface, else the first surface; back and forward send the
  same action. Use it in navigation items, for example a Sidebar item's own `action`.
- Form: optional two-way outputs `dirty` and `touched` (DataBinding only). `dirty` is written
  `true` once on the first user change of any member field, including keystrokes in TextField and
  NumberField before the field commits; `touched` is written `true` on the first blur of a member
  field. The server resets either with `false` and the next change or blur writes `true` again;
  the Form never writes `false`.
- Agent kit: Form `dirty` and `touched` are listed as C1 outputs. The generated reference names
  them under "Outputs to bind to a path", and `validateAgentMessages` reports a literal value with
  `OUTPUT_PROP_LITERAL`.
- Agent kit: Calendar `view` and `date` are listed as C1 outputs next to `month`. The generated
  reference names them under "Outputs to bind to a path", and `validateAgentMessages` reports a
  literal value with `OUTPUT_PROP_LITERAL`.
- Agent kit: AppShell `sidePanelOpen` and `sidePanelWidth` are listed as C1 outputs next to
  `sidebarCollapsed` and `sidebarOpen`. The generated reference names them under "Outputs to bind
  to a path", and `validateAgentMessages` reports a literal value with `OUTPUT_PROP_LITERAL`.

### Changed

- TextField: after the field itself sent a K1 Enter (Enter, or Ctrl/Cmd+Enter in `longText`, a
  Form submit) and nothing was typed since, an external change of its value replaces the draft even
  while the field keeps focus (the comment box clears after Ctrl+Enter sent it).
  Otherwise X6 holds: a focused field keeps its draft. No schema change.


- Runtime `location` (D43 amended): the client path keeps its query string, only the hash is
  dropped, so a server path such as `/orders?f=3` survives a reload, `navigate` and `follow`.
  `getPath()` reads `pathname + search`, `normalizePath` strips only `#…`, `pathBelow` matches the
  base on the pathname part and keeps the query, `pathnameOf` keeps the query, and a push is
  skipped when the target equals the current `pathname + search`. Not a catalog schema change.
- Table: a `pageSizeOptions` with a single valid value is a fixed page size: the
  rows-per-page selector is hidden, the value overrides `pageSize`, and in server mode it is
  written to `query.pageSize`, also over an external query with another size (corrected on mount
  with one `queryAction`). Server-mode tests now cover the header cycle asc → desc → none (none
  writes `sort: []`) and `showSearch: false` (the query keeps `search: ""`). Only the
  `pageSizeOptions` description changes in the schema.
- Table: in server mode a pending `queryAction` no longer shows the table's own loading overlay;
  the app's busy overlay shows the wait. The overlay follows only `loading`.
- Kanban: the column under a dragged card is highlighted by a tinted background instead of an
  outline ring.
- Text: `variant` and `tone` accept a data binding `{path}` or a string function call besides
  the literal enum values; the component re-renders when the bound value
  changes. A literal must still be one of the listed values; a resolved value outside the list
  renders the default (`body`, `default`). Additive: every existing payload stays valid. The
  `full` example binds `tone`.

## [1.0.0] - 2026-10-30

### Added

- Initial release of catalog `v1` with `catalogId`
  `https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json` (D22) for the
  A2UI v0.9.1 protocol. The catalog is a superset of the official basic catalog.
- Top-level `x-tswebui-version` field in `catalog.json` with the catalog semver (`1.0.0`).
- 48 components: Accordion, AddressAutocomplete, Alert, AppShell, AudioPlayer, Avatar, Badge,
  Button, ButtonGroup, Calendar, Card, Chart, CheckBox, ChoicePicker, Column, Combobox,
  DateTimeInput, Divider, FileUpload, Form, Icon, Image, ImageUpload, Kanban, List, Markdown,
  Modal, MultiSelect, NumberField, Preview, Progress, RadioGroup, RelationshipPicker, Row, Select,
  Sidebar, Slider, Stat, Stepper, Switch, Table, Tabs, Text, TextField, Toaster, TopBar, Video,
  Window.
- 18 functions: the 14 basic catalog functions by `$ref` (and, email, formatCurrency, formatDate,
  formatNumber, formatString, length, not, numeric, openUrl, or, pluralize, regex, required) and
  4 client functions (getLocale, getTheme, setLocale, setTheme).
- Published artifacts under `https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/`
  (user site, `pnpm catalog:publish`):
  `catalog.json`, `rules.txt` (LLM rules), `binding-map.json` and `examples/` (`index.json` plus
  `<Component>/minimal.json` and `<Component>/full.json`).
