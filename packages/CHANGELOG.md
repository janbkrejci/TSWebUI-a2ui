# Changelog of the TSWebUI packages

All notable changes of the `@tswebui/*` packages (until 0.1.0 `@tswebui-a2ui/*`) for the apps
that install them. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## Versioning

- All six packages have one version, also when only one of them changed. Install the same version of
  each.
- The version is semver. Before 1.0 an incompatible change raises the minor version, from 1.0 on the
  major version.
- These changes are incompatible:
  - a removed or renamed package, export, component prop or design token,
  - a narrower type, or a message or skin that was accepted and is now refused,
  - a new major version of React,
  - a new `catalogId`.
- An incompatible change has an entry under "Breaking" that says what to change in the app. Where
  possible, the old way keeps working for one more release, marked `@deprecated`.
- The A2UI catalog has its own version and its own changelog, `packages/catalog/CHANGELOG.md` in the
  repository.

## [Unreleased]

## [0.2.3] - 2026-12-21

### Fixed

- MultiSelect, ChoicePicker (its popover view) and RelationshipPicker are as high as the other
  controls with a skin whose `controlHeight` is under 36 px: the vertical padding of the trigger
  follows `--control-height`. The default look is unchanged.

## [0.2.2] - 2026-12-10

### Changed

- The packages are published to npmjs.org through npm trusted publishing (OIDC from GitHub
  Actions) instead of a token. Their code is the same as in 0.2.0. Version 0.2.1 was tagged but
  never published: a test that depended on the order of test files failed in CI.

## [0.2.0] - 2026-12-10

### Breaking

- The packages moved to the npm scope `@tswebui`: `@tswebui-a2ui/<name>` is now `@tswebui/<name>` for
  `protocol`, `schemas`, `renderer`, `catalog`, `react` and `agent`. Replace the scope in the
  `package.json` dependencies, in every import and CSS `@import`, and in the scope line of `.npmrc`
  (`@tswebui:registry=…`). There is no alias package under the old name.
- Unchanged: the `catalogId`, the localStorage keys `tswebui-a2ui:*` (saved preferences survive), the
  CSS variables and classes, the event names and `<tswebui-app>`.
- The packages are public on npmjs.org under the Apache License 2.0 (they were `UNLICENSED`). Remove
  the `@tswebui:registry=…` line and the registry token from `.npmrc`: npm needs neither. Every
  package carries `LICENSE`, `NOTICE` and its own `README.md`.

### Added

- AsideLayout has `title` (in one row with the collapse button), Accordion `variant` (`default`,
  `section`, `compact`) and Form `footerDivider`. Combobox draws its *Open* button inside the field,
  ImageUpload in single mode shows one image surface with *Change* and *Remove*, and a `link`
  Button has no horizontal padding.
- New component `AsideLayout` (a main area with a side panel that stands beside it on a wide window,
  sticky and collapsible, and moves under it on a narrow one). TextField has `plain` (the value as
  text with its label) and `valueAction` (the plain value as a link); Combobox has `openAction` (an
  *Open* button beside a selected value, a link when read-only); Form has `highlightDirtyFooter`.
  New string namespaces `asideLayout` and `combobox`.
- New components `Toolbar` (one row above a list: leading items, a growing search, trailing items),
  `FilterChips` (removable chips of the active conditions) and `Popover` (a button with an anchored
  panel of agent-rendered content, a count badge and a two-way `open`).
- Table has `toolbar` (a component drawn in place of its own toolbar row; a Toolbar in it gets the
  table's search and controls), `filterRowToggle`, the two-way `showFilterRow` and
  `filterRowAction`; a `datetime` column has `showSeconds` (false: no seconds).
- TextField has the prop `icon`.
- TopBar has an account menu (`account`), a search that collapses on a narrow window
  (`centerCollapse`) and `narrowHidden`; TextField has `shortcut`, which focuses it.
- The protocol inspector shows the current data of every surface ("Data").
- `@tswebui/react` exports `InspectorPanel` and `useInspectorHotkey`, for an app that opens the
  inspector itself.
- The name of a skin can be in Czech and English: `{ cs, en }`. `skinName` in
  `@tswebui/schemas/skin/name` gives the text for a language.
- Two skins: `@tswebui/schemas/skins/tabule` in the style of Windows 11 and
  `@tswebui/schemas/skins/hlinik` in the style of macOS.
- A skin can have the shadows `floating`, the font `-apple-system` and controls from 28 px.
- Surface tokens: `canvas` (the page behind the work), `surface` (tables, forms, board columns),
  `topbar`, each with its `-foreground`, and `divider`, the line between them. A skin can set the
  spacing scale `shape.spacing` (3 to 6 px a step), the CSS variable `--spacing`.
- Card has the prop `variant`: `bordered` (the default) or `surface`, a work surface without border
  or shadow.

### Changed

- Table draws no pagination bar (the rows-selected count, rows per page and the pager) while it has
  no rows: none at all, or none matching the filters and the search. No prop or type
  changed.
- The default light chart palette starts with blue (`--chart-1`), then teal and orange; the yellow
  is gone, the dark palette is unchanged. A bar of a `bar` Chart is at most 48 px wide, centred in
  its band, so one category on a wide plot is no slab across it.
- Table: while rows are selected for the bulk menu, the toolbar shows a selection bar (`{n}
  selected`, the bulk menu as a labelled button, *Clear selection*) instead of its content; the bulk
  menu is no longer in the actions column header, which exists only with a row menu. The own
  toolbar's order is title, search, Columns, the filter row toggle, create. The strings
  `table.selected` and `table.unselectAll` are gone; new are `table.selectedCount`,
  `table.clearSelection`, `table.columnFilters` and the namespace `toolbar`.
- The TopBar connection status shows only while the connection is lost.
- The type of `Skin.name` is a text or `{ cs, en }`. Code that shows it uses `skinName`.
- A field with a hidden label is centred in the TopBar.
- Inline code in Markdown has a background instead of backticks.
- An embedded `ShellHost` opens its windows in the surrounding window layer.
- Every field has the same gap between label, control and message; a Form row is 4 px higher.
- Dialogs have equal space above and below their content, and the close button is in line with the
  title.
- Popovers, menus, tooltips and dialogs opened in a Window stand outside its frame, and the root
  portal host is a child of `body`, so no container clips them.
- The mobile Sidebar and side panel stand below dialogs and popovers.
- The AppShell content stands on `canvas`, a light grey in the default look; the TopBar uses
  `topbar` and its line `divider`. Table, Kanban columns and Calendar are surfaces without a border.
  The default `sidebar` is a light grey (dark: a tone between canvas and surface).
- Denser screens: a `##` heading (the page title) is 24 px instead of 32 px, the whole heading scale
  is smaller; a table body row is 40 px; a Form field row is about 64 px, its empty message slot is
  4 px, so a message makes its row higher instead of fitting into reserved space.

### Fixed

- Errors of a LineItems row go with the row when it moves and away when it is deleted. The client
  re-keys the map at the Form's `errors` path.
- A weighted child of a Column of automatic height no longer collapses.

## [0.1.0]

The first release.

- `@tswebui-a2ui/protocol`: the A2UI 1.0 types and the validation of messages.
- `@tswebui-a2ui/schemas`: the component schemas, the catalog and the skin format, without React.
- `@tswebui-a2ui/renderer`: the engine that renders A2UI surfaces.
- `@tswebui-a2ui/catalog`: the React components.
- `@tswebui-a2ui/react`: the whole client as one component, `<A2UIApp>`, and its styles.
- `@tswebui-a2ui/agent`: the agent's side, for the browser or a server.
