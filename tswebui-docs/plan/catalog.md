# TSWebUI A2UI catalog specification (A2UI 1.0)

Date: 2026-10-16. Binding input: [decisions.md](decisions.md) (D1–D43, final; where this document disagrees, the decision wins). This document is the master for the component inventory (§3, C01–C54) and component props; [architecture.md](architecture.md) refers here.

Sources read for this document:

| Ref | Source |
|---|---|
| SP | A2UI 1.0 spec (D19), `github.com/a2ui-project/a2ui` at commit `36725eee042da90c526f469f94246f96e16fdc35`, vendored in `packages/protocol/schemas/a2ui/v1_0/` (`json/common_types.json`, `json/renderer_to_agent.json`, `json/agent_to_renderer.json`, `json/catalog_definition.json`, `catalogs/basic/catalog.json`, `catalogs/basic/basic_catalog_implementation_guide.md`, `docs/a2ui_protocol.md`, `docs/a2ui_custom_functions.md`, `test/cases/*.json`). Reference renderer behaviour: `typescript/core/web_core/src/universal/basic_catalog/components/*.ts`. |
| TS | The TSWebUI-shadcn library, `main` 22c56cd, TsTable read from `origin/main` e12b952 (#66). Paths below are relative to `src/components/`. |
| OB | The Omnibus client at commit 093edac. Paths below are relative to its source folder (`src/`). |
| RU | The RÚIAN reference of the TSWebUI-shadcn library (`proxy_server.js`, `index.html`, `README.md`). |
| OT | The original TSWebUI, its form field `ts-form-field.js` (image field). |

Reference codes used in this document: `C01`… components, `S1`… verified spec facts, `X1`… catalog-wide conventions, `RF1`… renderer features the components depend on, `B1`… source bugs not to port, `K1`… keyboard decisions, `F1`… formatting rules, `L1`… library string groups, `N1`… primitives not exposed, `Q1`… questions (answered in `decisions.md`, see §10).

---

## 1. Verified A2UI 1.0 facts (S)

All quoted names were read from the vendored spec. Nothing in this section is UNVERIFIED unless marked.

| Code | Fact |
|---|---|
| S1 | Target: official A2UI 1.0, the only version (D19). Every message carries `"version": "1.0"`, another version is refused. Schema `$id`s start with `https://a2ui.org/specification/v1_0/`, capability objects use the key `"1.0"` (architecture §1.4). |
| S2 | Basic catalog: `$id` = `catalogId` = `https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json`. Top-level keys: `$schema`, `$id`, `protocolVersion`, `title`, `description`, `catalogId`, `instructions`, `components`, `functions`, `$defs`. `$defs` holds `Weight` (number), `anyComponent` (oneOf + `discriminator.propertyName: "component"`) and `anyFunction`. |
| S3 | Basic components (18): `Text, Image, Icon, Video, AudioPlayer, Row, Column, List, Card, Tabs, Modal, Divider, Button, TextField, CheckBox, ChoicePicker, Slider, DateTimeInput`. A component schema holds the props (Checkable ones `allOf[Checkable, {...}]`); the message envelope adds `ComponentCommon` and `"unevaluatedProperties": false`. |
| S4 | `ComponentCommon` = `{id: ComponentId (required), @catalogId?, @accessibility?: {label?: DynamicString, description?: DynamicString, live?: off \| polite \| assertive, hidden?: DynamicBoolean}, @metadata?: {extensions?}}`. |
| S5 | Dynamic types: `DynamicString`, `DynamicNumber`, `DynamicBoolean`, `DynamicStringList` = literal \| `DataBinding {"@path"}` (exactly one key, `additionalProperties: false`) \| `FunctionCall {"@call", args?, catalogId?}`. `DynamicValue` = string \| number \| boolean \| array \| plain object \| DataBinding \| FunctionCall. A literal key starting with `@` is written `@@`. |
| S6 | `ChildList` = `ComponentId[]` \| `{componentId, path}` template (`path` without `@`). Catalog authors MUST type child references as `$ref Child` (or `ComponentId`) / `$ref ChildList` so validators can check them. |
| S7 | `Action` = `{event: {name, context?: {[k]: DynamicValue}, userMessage?: DynamicString}}` \| `{functionCall: FunctionCall}`; both `additionalProperties: false`. |
| S8 | `CheckRule` = `{condition: DataBinding \| FunctionCall (required), message?: string}`. `Checkable` = `{@checks?: CheckRule[]}`. A condition gives a ValidationResult `{valid, code?, message?, severity?}` or a boolean (architecture §1.10). |
| S9 | `Checkable` is mixed into `Button, TextField, CheckBox, ChoicePicker, Slider, DateTimeInput`. On Button, a failing check disables the button. Reference renderer (`basic-catalog-a2ui-lit-element.ts`) shows `validationErrors` whenever `isValid === false`, i.e. also before the user touched the field. |
| S10 | Basic functions: `required, regex, length, numeric, email, formatString, formatNumber, formatCurrency, formatDate, pluralize, openUrl, and, or, not`. The first five return a ValidationResult. `required` = not null, not undefined, not `""`, not `[]` (so `false` passes). `openUrl` must allow only `http:`/`https:` and open with `noopener,noreferrer`. `formatDate.format` is a Unicode TR35 pattern. |
| S11 | Renderer→agent: `{version, action: {name, surfaceId, sourceComponentId, timestamp, context, userMessage?, metadata?}}` (the first five required) or `{version, error: {code: "VALIDATION_FAILED" \| "UNALLOWED_PARENT" \| "UNALLOWED_CHILD", surfaceId, path, message}}` / generic `{code, message}` with exactly one of `surfaceId` and `functionCallId`. |
| S12 | Agent→renderer: `createSurface {surfaceId, catalogId?, sendDataModel?, components?, dataModel?, metadata?}`, `updateComponents {surfaceId, components}`, `updateDataModel {surfaceId, path? (default "/"), value (required, null = remove key)}`, `deleteSurface {surfaceId}`. Exactly one component must have `id: "root"`. |
| S13 | Two-way binding: inputs write to the local data model "immediately upon user interaction". Writes are never sent by themselves; they reach the server via action `context` or `sendDataModel` metadata. |
| S14 | Path scope: absolute paths start with `/`; inside a ChildList template, paths without leading `/` are relative to the item. |
| S15 | Exact basic props (required in bold): Text **text** DynamicString (headings as Markdown `#`–`#####`), variant `caption,body` (body). Image **url**, description, fit `contain,cover,fill,none,scaleDown` (fill), variant `icon,avatar,smallFeature,mediumFeature,largeFeature,header` (mediumFeature). Icon **name** = enum of 59 names \| `{svgPath: DynamicString}` \| DataBinding. Video **url**, posterUrl DynamicString. AudioPlayer **url**, description. Row/Column **children** ChildList, justify `start,center,end,spaceBetween,spaceAround,spaceEvenly,stretch` (start), align `start,center,end,stretch` (stretch). List **children**, direction `vertical,horizontal` (vertical), align (stretch). Card **child** Child. Tabs **tabs** `[{title: DynamicString, child: Child}]` minItems 1. Modal **trigger**, **content** (Child). Divider axis `horizontal,vertical` (horizontal). Button **child**, **action**, variant `default,primary,borderless` (default). TextField **label**, **value** DynamicString, placeholder DynamicString, variant `longText,number,shortText,obscured` (shortText). CheckBox **label**, **value** DynamicBoolean. ChoicePicker label, variant `multipleSelection,mutuallyExclusive` (mutuallyExclusive), **options** `[{label: DynamicString, value: string}]`, **value** DynamicStringList, displayStyle `checkbox,chips` (checkbox), filterable boolean (false). Slider label, min number (0), **max** number, **value** DynamicNumber, steps integer ≥ 1. DateTimeInput **value** DynamicString ("initialize with an empty string"), enableDate (false), enableTime (false), min, max (ISO `date`/`time`/`date-time`), label. Button, TextField, CheckBox, ChoicePicker, Slider and DateTimeInput are Checkable. `Child` is an alias of ComponentId. |
| S16 | The 59 basic icon names: `accountCircle add arrowBack arrowForward attachFile calendarToday call camera check close delete download edit event error fastForward favorite favoriteOff folder help home info locationOn lock lockOpen mail menu moreVert moreHoriz notificationsOff notifications pause payment person phone photo play print refresh rewind search send settings share shoppingCart skipNext skipPrevious star starHalf starOff stop upload visibility visibilityOff volumeDown volumeMute volumeOff volumeUp warning`. |
| S17 | Reference renderer details adopted here: Modal opens on a click that bubbles from the trigger wrapper, the trigger's own action still fires. DateTimeInput uses `enableDate ?? !enableTime` (both absent means date only) and writes local wall time `YYYY-MM-DD`, `YYYY-MM-DDTHH:mm:ss`, or `HH:mm` without an offset (this catalog writes date-times with an offset instead, D17, X7). ChoicePicker `mutuallyExclusive` writes a one-element array. TextField `variant: "number"` still writes a string. |
| S18 | Catalogs should carry both `$id` and `catalogId` with the same URI. Custom functions go into `functions` (a map by name with `returnType`, `allowedCallers`, `requiresUserActivation`) and into `$defs.anyFunction`. |

Spec gaps this catalog must fill itself: no `disabled`, `readOnly`, `visible`, `error`, `hint` on basic inputs, `placeholder` only on TextField; no bindable `open` on Modal; no active-index binding on Tabs; no server-error transport; no component-level actions other than Button `action`.

---

## 2. Catalog-wide conventions (X)

| Code | Convention |
|---|---|
| X1 | Catalog file: one JSON Schema document, `$schema` 2020-12, `$id` = `catalogId` = `https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json` (D22). `protocolVersion` is `"1.0"` and `instructions` holds the rules text. It defines all 54 components below, `$defs.anyComponent` with the `component` discriminator, `$defs.anyFunction` = the 14 basic functions plus the 9 client functions `getLocale`, `getTheme`, `setLocale`, `setTheme`, `getTimeZone`, `setTimeZone`, `navigate` (architecture §3.5, D43; `path` a literal starting with `/` or a `{"@path"}` binding resolved when it runs), `download`, `focus` (G4). Messages carry `version: "1.0"` (D19). `download {filename, content \| url, mimeType?}` saves a file in the browser: `content` as text (default `text/plain;charset=utf-8`, else `mimeType`) or the resource at `url` (http(s), relative, `blob:` or `data:`; other protocols are an error), exactly one of `content` and `url`. `focus {componentId}` moves the focus to the field control of that component on the same surface (DOM id `fieldDomIds(surface, componentId, scope).control`, in a template the item's field first, then the root one) and selects its text; an unknown id is ignored. Both return nothing and are used as `action.functionCall` or called by the agent (architecture §3.13). |
| X2 | D9 rule applied: the 18 basic components keep name, every basic prop, its type, default and required status. Extensions are optional props only. Two places widen an existing enum (Button `variant`, Icon `name`); a basic-catalog message stays valid against this catalog. D20 accepts the widening. |
| X3 | Common extension on every component: `visible: DynamicBoolean` (default `true`). `false` renders nothing, no box, no gap. Inside Form rows and Sidebar sections a hidden child is removed before layout is computed. Implemented once in the renderer node (RF11). Basic `weight` (flex-grow inside Row/Column) and `@accessibility.label/description` (mapped to `aria-label` / `aria-description` on the component's main focusable or root element) apply to all components. |
| X4 | Field base (FB). Every input component (C19–C34) accepts the FB props below in addition to its own. They are not repeated in each section; a section lists only deviations. |
| X5 | Action dispatch: a prop of type `Action` either dispatches `event.name` with `context` = resolved author `event.context` plus the component keys documented per component (component keys win on conflict), or runs `functionCall` locally. The dispatch promise resolves after the server response has been applied (OB `renderer/registry.ts` `fire/fireAction` semantics). Components use it for pending state. |
| X6 | Two-way binding: when `value` (or another prop marked 2W) is a DataBinding, user changes are written to the resolved absolute path immediately. When it is a literal, the component keeps a local copy initialised from the literal and writes nothing. External `updateDataModel` changes re-render the control, except that a focused text control keeps its in-progress draft (TS `text-widget.tsx` mirror state, OB Combobox focus rule). |
| X7 | Wire values (D11): dates `YYYY-MM-DD`, date-times ISO 8601 local time with offset `YYYY-MM-DDTHH:mm:ss+02:00` (D17), times `HH:mm[:ss]`, empty date-ish value `""` (spec default), empty number `null`, choice values keep their JSON type (string, number, boolean), files are `FileRef` objects `{id, name, size, type, url}` produced by the upload endpoint. No `Date`, `File`, `Blob` or `undefined` is ever written. |
| X8 | Icon names: one `IconName` type shared by Icon and every `icon` prop = the 59 basic names (S16) plus the extension names in §4 C03. Rendered with lucide-react through a static map (RF6), never the whole `icons` object (TS `button-widget.tsx`, `infobox-widget.tsx` import the full map, B20). |
| X9 | Tones: `Tone` = `neutral | info | success | warning | danger`. Colours come from theme tokens (`--success`, `--warning`, `--info` and `-foreground` variants added next to shadcn `--destructive`), never from hard-coded oklch/blue/amber/green classes (TS `utils.ts getButtonVariantClasses`, `infobox-widget.tsx`, `button-group-widget.tsx`, B21). |
| X10 | Library strings (button labels, aria labels, empty states, validation messages) live in the client locale bundle (D10, §7). Content strings come from the agent. Every prop that overrides a library string is optional and `DynamicString`. |
| X11 | Every component task delivers: React component under the renderer registry, its JSON Schema fragment in the catalog, at least one example message file validated against the catalog (used by the gallery, D4), and DOM tests (vitest + Testing Library + jsdom) covering the listed acceptance tests. |
| X12 | Library defaults. A widget never throws on missing or malformed props: it renders a safe default and logs once with `console.warn` (OB "tolerate undefined/partial props"). |

### 2.1 Field base props (FB)

| Prop | Type | Req | Default | Description |
|---|---|---|---|---|
| label | DynamicString | per component | — | Label above the control (inline for CheckBox/Switch). Required on TextField and CheckBox (basic). |
| value | per component | per component | — | 2W. |
| @checks | CheckRule[] | no | [] | Spec client checks (S8). Evaluated reactively (RF3). |
| required | boolean (literal) | no | false | Visual `*` (aria-hidden) plus sr-only "(povinné)"/"(required)", `aria-required`, and an implicit check using `required` with message L-`form.requiredMessage`. For CheckBox/Switch the implicit check is `value === true`. TS `ts-form-field.tsx` asterisk + sr-only. |
| disabled | DynamicBoolean | no | false | Native disabled, dimmed. Inherited from an ancestor Form. |
| readOnly | DynamicBoolean | no | false | Same look as editable (TS `getFieldClasses` readonly classes: no ring, no shadow, `cursor-default`), no writes, no actions, popups cannot open. Stays focusable (B12). Inherited from an ancestor Form. |
| placeholder | DynamicString | no | per component | For text-like and picker controls. |
| hint | DynamicString | no | — | Helper text in the message slot when no error is shown. |
| error | DynamicString | no | — | Server error for this field (bind it to an errors path). |
| hideLabel | boolean | no | false | Keeps the empty label slot for row alignment, moves the label to `aria-label` (TS `ts-form-field.tsx`). |
| autofocus | boolean | no | false | Focus on mount, and when the containing Form tab becomes active. |
| changeAction | Action | no | — | Fired after a committed user change (commit moment defined per component). Context adds `{value}`. Replaces TS `onFieldChange(name, value, data)`. |
| enterBehavior | `submit \| next \| none` | no | `submit` inside a Form, `none` outside | K1. Replaces TS `enterAction` strings `"submit"`, `"focus:next"`. |
| enterAction | Action | no | — | Fired on Enter instead of `enterBehavior`. Context adds `{value}`. Replaces TS `enterAction: "<custom>"`. |
| escapeAction | Action | no | — | Fired on Escape after popups are closed (K2). Context adds `{value}`. Replaces TS `escapeAction: "<custom>"`. Escape never clears a field (D18). |
| excludeFromSubmit | boolean | no | false | Form omits this field's path from the automatic `data` context (TS `filterExcludeFromSubmit`). |

Field frame (all inputs, standalone or in a Form): label slot `min-h-8` with label aligned to the bottom, control, message slot `min-h-5` with `text-xs leading-tight`. The label stands 4px above the visible control and the message 4px below it (or below its detail or last button), the same in every field; a control has no outer space of its own. Message priority: (1) first failing check message, shown only after the field was blurred once or a Form submit was attempted; (2) server error (`error` prop, then Form `errors` entry, unless marked stale, §5.6); (3) `hint`. When a message is an error: label `text-destructive`, control `aria-invalid="true"`, `border-destructive`, `aria-describedby` points to the message element. DOM ids derive from the component id via TS `sanitizeId` (non-alphanumerics to `-`, collapse, trim).

### 2.2 Renderer features the catalog depends on (RF)

These are not catalog components. Each is a prerequisite task for the components that list it.

| Code | Feature |
|---|---|
| RF1 | Binding resolution (absolute, template-relative S14), `api.write(prop, value)` two-way writes, per-path subscriptions (OB `renderer/store.ts`, `bindings.ts`). |
| RF2 | Action dispatch per X5 incl. `functionCall` execution and the settle promise. |
| RF3 | Function engine for the 14 basic functions and the check evaluator (reactive, returns failing messages per component). |
| RF4 | Form context: field registry (component id, resolved value path, checks, element ref, tab index, visibility, disabled/readOnly), touched and submitAttempted state, inherited `disabled`/`readOnly`, error map lookup, pending-upload counter. |
| RF5 | Locale and format service: `cs`/`en`, cached Intl formatters (OB `renderer/format.ts`), date-fns locale, library string bundle, `formatString` interpolation. |
| RF6 | Icon registry `IconName → lucide component`. |
| RF7 | Child rendering: `renderChild(id)`, ChildList arrays and templates with scope; missing child renders a dev placeholder `#id?` (OB). |
| RF8 | Upload service: `POST` multipart to the upload endpoint given by the component's `uploadUrl` (default `/api/uploads` on the agent server), progress events, abort, response `FileRef`. Demo server side is a backend task. |
| RF9 | Theme tokens: shadcn neutral tokens + `--success/--warning/--info(-foreground)` + `--chart-1..6`; light/dark. |
| RF10 | Overlay layering: portals for Radix popovers/dialogs work inside Windows and Modals; z-order Window < Modal < popover < Toaster. No container clips a popup: the root portal host is in the body, a Modal's beside its scrolling panel, a Window's outside its transformed frame. At the edge of the viewport a popup flips, moves or scrolls. |
| RF11 | `visible` common prop and per-node error boundary (a throwing widget renders an error box, not a blank surface). |
| RF12 | Catalog schema build and validation (ajv 2020) used by tests, the demo server and the gallery. |
| RF13 | Demo server RÚIAN proxy `GET /api/ruian/suggest?q=`, `GET /api/ruian/address/:kod` (architecture §9.4, backend task, §4 C34). |
| RF14 | Demo server scenario support for Table server mode (`queryAction` handler returning pages). |

---

## 3. Component inventory

This is the one numbered component list of the project (54 components). `architecture.md` and the code use these codes.

Size: S = one agent run with tests, small surface. M = one agent run, substantial behaviour. L = must be split into the sub-tasks listed in its section.

| Code | Name | Category | Source | Size | Depends on |
|---|---|---|---|---|---|
| C01 | Text | content (basic) | SP; OB `catalog/content.tsx` Text | S | RF1, RF5 |
| C02 | Image | media (basic) | SP; OB `content.tsx` Image | S | RF1 |
| C03 | Icon | content (basic) | SP; OB `catalog/icons.tsx`; TS lucide usage | S | RF6 |
| C04 | Video | media (basic) | SP | S | RF1 |
| C05 | AudioPlayer | media (basic) | SP | S | RF1 |
| C06 | Markdown | content | TS `ts-form/widgets/markdown-widget.tsx`, `markdown-render.tsx` | S | RF5 |
| C07 | Badge | content | TS `ui/badge.tsx`; OB `content.tsx` Badge | S | RF6, RF9 |
| C08 | Alert | feedback | TS `ts-form/widgets/infobox-widget.tsx`, `ui/alert.tsx`; OB `content.tsx` Alert | S | RF2, RF6, RF7, RF9 |
| C09 | Preview | media | OB `catalog/files.tsx` Preview | S | RF5 |
| C10 | Row | layout (basic) | SP; OB `catalog/layout.tsx` | S | RF7 |
| C11 | Column | layout (basic) | SP; OB `layout.tsx` | S | RF7 |
| C12 | List | layout (basic) | SP; OB `layout.tsx` List | S | RF7 |
| C13 | Card | layout (basic) | SP; TS `ui/card.tsx`; OB `layout.tsx` Card | S | RF7 |
| C14 | Tabs | layout (basic) | SP; TS `ui/tabs.tsx`, `ts-form/ts-form-layout.tsx`; OB Tabs | S | RF1, RF2, RF7 |
| C15 | Accordion | layout | TS `ui/accordion.tsx` | S | RF1, RF7 |
| C16 | Modal | layout (basic) | SP; TS `ui/dialog.tsx`; OB `layout.tsx` Modal | M | RF1, RF2, RF7, RF10 |
| C17 | Divider | layout (basic) | SP; TS `ts-form/widgets/separator-widget.tsx`, layout separator in `ts-form-layout.tsx`, `ui/separator.tsx` | S | — |
| C18 | Button | action (basic) | SP; TS `ts-form/widgets/button-widget.tsx`, `ts-form/index.tsx` bar buttons, `ts-form-confirmation-dialog.tsx`, `ui/button.tsx`, `ui/alert-dialog.tsx`; OB `inputs.tsx` Button | M | RF2, RF3, RF4, RF7 |
| C19 | TextField | input (basic) | SP; TS `widgets/text-widget.tsx` (text, password), `widgets/textarea-widget.tsx` | M | RF1–RF5 |
| C20 | NumberField | input | TS `widgets/number-widget.tsx`, `ts-form/utils.ts`; OB `renderer/format.ts` | M | RF1–RF5 |
| C21 | Slider | input (basic) | SP; TS `widgets/slider-widget.tsx` | S | RF1–RF4 |
| C22 | CheckBox | input (basic) | SP; TS `widgets/checkbox-widget.tsx` | S | RF1–RF4 |
| C23 | Switch | input | TS `widgets/switch-widget.tsx` | S | C22 |
| C24 | ChoicePicker | input (basic) | SP; TS multiselect/select internals; OB `inputs.tsx` ChoicePicker | M | C25, C26 |
| C25 | Select | input | TS `widgets/select-widget.tsx` | S | RF1–RF5 |
| C26 | MultiSelect | input | TS `widgets/multi-select-widget.tsx` | M | RF1–RF5 |
| C27 | Combobox | input | TS `widgets/combobox-widget.tsx`; OB `inputs.tsx` Combobox (searchAction) | M | RF1–RF5 |
| C28 | RadioGroup | input | TS `widgets/radio-widget.tsx` | S | RF1–RF4 |
| C29 | ButtonGroup | input | TS `widgets/button-group-widget.tsx` | M | RF1–RF4, RF9 |
| C30 | DateTimeInput | input (basic) | SP; TS `widgets/date-widget.tsx`, `widgets/datetime-widget.tsx`, `ts-form/utils.ts`; OB `inputs.tsx` DateTimeInput | L | RF1–RF5 |
| C31 | FileUpload | input | TS `widgets/file-widget.tsx`; OB `catalog/files.tsx` FileUpload | L | RF1–RF5, RF8 |
| C32 | ImageUpload | input | OT `ts-form-field.js` (`case 'image'`); C31 | S | C31 |
| C33 | RelationshipPicker | input | TS `widgets/relationship-widget.tsx` | L | C36, C16 |
| C34 | AddressAutocomplete | input | RU `index.html`, `proxy_server.js` | M (+ RF13 backend) | RF1–RF5, RF13 |
| C35 | Form | container | TS `ts-form/index.tsx`, `ts-form-layout.tsx`, `ts-form-field.tsx`, `ts-form-confirmation-dialog.tsx`, `types.ts`, `utils.ts` | L | RF1–RF7, C18 |
| C36 | Table | data | TS `ts-table/index.tsx`, `columns.tsx`, `filters.ts`, `ts-table-toolbar.tsx`, `ts-table-view.tsx`, `ts-table-pagination.tsx` (origin/main); OB `catalog/data.tsx` DataTable (server paging) | L | RF1–RF7, RF14 |
| C37 | Kanban | data | OB `catalog/kanban.tsx`, `kanbanModel.ts` | M | RF1, RF2, RF5 |
| C38 | Calendar | data | OB `catalog/calendar.tsx`, `calendarModel.ts` | M | RF1, RF2, RF5 |
| C39 | Chart | data | OB `catalog/data.tsx` Chart | L | RF5, RF9 |
| C40 | Stat | data | OB `catalog/content.tsx` Stat, Sparkline | S | RF5, RF9 |
| C41 | Stepper | data | OB `catalog/data.tsx` Stepper | S | RF6 |
| C42 | Toaster | feedback | OB `catalog/data.tsx` Toaster; TS `ui/sonner.tsx` | M | RF1, RF5, RF10 |
| C43 | AppShell | shell | TS `ts-layout/index.tsx`, `ts-sidebar/index.tsx` (SidebarProvider, SidebarInset) | M | RF1, RF7 |
| C44 | TopBar | shell | TS `ts-topbar/index.tsx`, `ts-logo/index.tsx`, `mode-toggle/index.tsx`, `locale-toggle/index.tsx` | M | C43, RF5, RF9 |
| C45 | Sidebar | shell | TS `ts-sidebar/index.tsx` | L | C43, RF2, RF6 |
| C46 | Window | shell | TS `ts-window/index.tsx` | L | RF1, RF2, RF7, RF10 |
| C47 | Avatar | content | OB `catalog/content.tsx` Avatar | S | RF5, RF9 |
| C48 | Progress | feedback | OB `catalog/content.tsx` Progress | S | RF5, RF9 |
| C49 | MoneyField | input | Omnibus (money) | M | C20 |
| C50 | LineItems | input | Omnibus (line items) | L | C20, C27, C49 |
| C51 | Toolbar | data | Omnibus (list toolbar) | M | C36 |
| C52 | FilterChips | data | Omnibus (list toolbar) | S | C07 |
| C53 | Popover | layout | Omnibus (list toolbar) | M | C18 |
| C54 | AsideLayout | layout | Omnibus (record form panel) | S | C10 |

Mapping of the 21 TsForm widget types (TS `ts-form/widget-types.ts` `TsFieldType`): `text`, `password`, `textarea` → C19; `number` → C20; `slider` → C21; `select` → C25; `multiselect` → C26; `combobox` → C27; `radio` → C28; `checkbox` → C22; `switch` → C23; `button-group` → C29; `date`, `datetime` → C30; `file` → C31; `button` → C18; `separator` → C17; `empty` → Form row item without `child` (C35); `table` → C36 bound to a Form path; `relationship` → C33; `infobox` → C08; `markdown` → C06.

---

## 4. Components

Section template: identity, props table (2W = two-way bound), actions, checks, behaviours to port, bugs not to port, acceptance tests (AT), size and split.

### 4.1 Content and media

#### C01 Text

Category content (basic). Source: SP `Text`; OB `catalog/content.tsx` `Text` (tone, align, truncate).

| Prop | Type | Req | Default | Description |
|---|---|---|---|---|
| text | DynamicString | yes | — | Content. Simple Markdown only (S15 description: no HTML, images, links). |
| variant | DynamicString (literal one of `caption body`) | no | body | Basic; ext.: bindable (path or string function call), unknown bound value → body. Headings are Markdown `#`–`#####` in `text`. |
| tone | DynamicString (literal one of `default muted info success warning danger`) | no | default | Ext. Colour token; bindable (path or string function call), unknown bound value → default. |
| align | `start center end` | no | start | Ext. |
| truncate | boolean | no | false | Ext. Single line with ellipsis and `title` = full text. |

Actions: none. Checks: n/a.
Behaviours: a `text` that is one Markdown heading line (`#`–`######`, the last capped at level 5) renders `<h1>`–`<h5>` with relative sizes 2.5/2/1.75/1.5/1.25× base and wins over `variant`; a heading inside a longer text renders as a heading block (`role="heading"`, `aria-level`) with the same classes. Caption `<p>` 0.8× muted, body `<p>`. Inline Markdown subset: `**bold**`, `*italic*`, `` `code` ``, line breaks, bullet and numbered lists. Links render as plain text, images and raw HTML are dropped. If Markdown fails, strip `**`, `#`, `` ` `` markers. `null`/`undefined` renders `""`; numbers and booleans are stringified (spec type conversion). Text inherits colour so it adapts inside a primary Button. `variant` and `tone` may be bound to a path or computed by a string function call (G3); a literal must be one of the listed values, a resolved value outside the list renders the default, and the component re-renders when the bound value changes.
AT: (1) each variant renders the right tag; (2) bound `text` re-renders on `updateDataModel`; (3) `formatString` value interpolates `${/a}`; (4) `**x**` renders `<strong>`; (5) `[a](http://x)` renders no `<a>`; (6) `<script>` text is rendered inert; (7) truncate sets `title`; (8) missing `text` renders empty without throwing; (9) bound `tone`/`variant` follow `updateDataModel`, an unknown bound value renders the default.
Size S.

#### C02 Image

Category media (basic). Source: SP `Image`; OB `content.tsx` `Image` (placeholder on failure).

| Prop | Type | Req | Default | Description |
|---|---|---|---|---|
| url | DynamicString | yes | — | Image URL (http, https, data:image, blob). |
| description | DynamicString | no | "" | `alt` text. |
| fit | `contain cover fill none scaleDown` | no | fill | CSS object-fit (`scaleDown` → `scale-down`). |
| variant | `icon avatar smallFeature mediumFeature largeFeature header` | no | mediumFeature | icon 24×24; avatar 40×40 round; smallFeature 100×100; mediumFeature 100% width up to 300px; largeFeature 100% width, max-height 400px; header 100% width, 200px high, cover. |

Behaviours: missing or failing `url` renders a muted placeholder box with the `photo` icon and `role="img"` + `aria-label` = description (OB). A new `url` resets the failed state. `javascript:` URLs are rejected.
AT: variant sizes via classes; fit mapping; `onError` shows placeholder; url change reloads; alt from description.
Size S.

#### C03 Icon

Category content (basic). Source: SP `Icon`; OB `catalog/icons.tsx` (54 glyph names used by the extension list); TS lucide names (`ArrowLeftRight` etc. in `button-widget.tsx`).

| Prop | Type | Req | Default | Description |
|---|---|---|---|---|
| name | IconName \| `{svgPath: DynamicString}` \| DataBinding | yes | — | Basic oneOf, enum widened (X2, X8). `svgPath` is a DynamicString; a value that does not resolve to a string draws nothing. |
| size | `xs sm md lg` (12/16/20/24 px) | no | lg | Ext. Guide suggests 24. |
| tone | Tone \| `muted` | no | inherit | Ext. Default inherits `currentColor`. |

IconName extension names (all camelCase, mapped to lucide): `chevronUp chevronDown chevronLeft chevronRight arrowUp arrowDown arrowUpward arrowDownward checkCircle cancel remove filter sort group schedule trendingUp trendingDown barChart pieChart openInNew logout label layers gridView list inbox chat bolt contentCopy lightMode darkMode desktop description save undo redo link map dashboard business cloudUpload clear dragIndicator expandMore expandLess`.
Behaviours: unknown name renders nothing and warns once (OB). `svgPath` renders `<svg viewBox="0 0 24 24"><path d=…/></svg>`, `fill="currentColor"`. Decorative by default (`aria-hidden="true"`); when `@accessibility.label` is set: `role="img"` + `aria-label`.
AT: every basic name resolves to a lucide component (table-driven test over the 59 + extension names); svgPath renders a path; bound name switches icon; unknown name renders nothing; a11y label switches role.
Size S. Note B20 (TS imports the whole lucide `icons` map).

#### C04 Video

Category media (basic). Source: SP `Video`.

| Prop | Type | Req | Default | Description |
|---|---|---|---|---|
| url | DynamicString | yes | — | Video URL. |
| posterUrl | DynamicString | no | — | Basic. Poster image. |
| description | DynamicString | no | — | Ext. `aria-label` and fallback text. |

Behaviours: native `<video controls preload="metadata" playsInline>` at 100% width (guide). URL change reloads. Error shows fallback text L-`media.unavailable` with a link to the URL.
AT: controls attribute present; url binding change updates `src`; error fallback; poster attribute.
Size S.

#### C05 AudioPlayer

Category media (basic). Source: SP `AudioPlayer`.

| Prop | Type | Req | Default | Description |
|---|---|---|---|---|
| url | DynamicString | yes | — | Audio URL. |
| description | DynamicString | no | — | Basic. Shown as a caption above the player and used as `aria-label`. |

Behaviours, AT: as C04 with `<audio controls>` full width.
Size S.

#### C06 Markdown

Category content. Source: TS `ts-form/widgets/markdown-widget.tsx`, `markdown-render.tsx`.

| Prop | Type | Req | Default | Description |
|---|---|---|---|---|
| content | DynamicString | yes | — | GFM Markdown. Replaces TS `content` and `value` (both strings). |

Behaviours to port: react-markdown 10 + remark-gfm 4 loaded with `React.lazy` so the main bundle does not include them (Suspense fallback `null`); `prose prose-sm dark:prose-invert max-w-none`, bordered tables full width; links open in a new tab with `rel="noopener noreferrer"`; fenced code with `language-x` renders with Prism syntax highlighting inside `relative group my-4` plus a copy button; inline code stays `<code>`; raw HTML is not rendered (react-markdown default) and unsafe URLs are neutralised (default `urlTransform`).
Bugs not to port: B30 copy button uses `navigator.clipboard` without the insecure-context fallback (use the TS `columns.tsx copyTextToClipboard` fallback); copy button has no accessible name (add L-`common.copy`) and is only visible on hover (also show on focus-visible); code theme is always `oneDark` (use a light theme in light mode).
AT: heading/list/table rendering; link target and rel; code block highlighted and copy writes text (mock clipboard and fallback); `<img onerror>` in content is not executed; `javascript:` link neutralised; bound content updates.
Size S.

#### C07 Badge

Category content. Source: TS `ui/badge.tsx` (variants default, secondary, destructive, outline); OB `content.tsx` Badge (tone, variant solid/soft/outline, dot).

| Prop | Type | Req | Default | Description |
|---|---|---|---|---|
| text | DynamicString | yes | — | Label. |
| tone | Tone | no | neutral | Colour. |
| variant | `solid soft outline` | no | soft | Fill style. |
| dot | boolean | no | false | Small dot before the text. |
| icon | IconName | no | — | Leading icon. |

AT: tone × variant classes use tokens; dot renders; bound text updates.
Size S.

#### C08 Alert

Category feedback. Source: TS `widgets/infobox-widget.tsx` (variants, icon, closable, role), `ui/alert.tsx`; OB `content.tsx` Alert (`dismissAction`).

| Prop | Type | Req | Default | Description |
|---|---|---|---|---|
| title | DynamicString | no | — | TS `label` (AlertTitle). |
| text | DynamicString | no | "" | TS `content`. Plain text. |
| child | ComponentId | no | — | Rich body rendered after `text`. Replaces TS `value: ReactNode`. |
| variant | `default information success warning destructive` | no | default | TS names kept. |
| icon | IconName | no | per variant | Overrides default icon: default/information/destructive `info`, warning `warning`, success `checkCircle` (TS `defaultIconMap`). |
| closable | boolean | no | false | Shows close button (aria-label L-`common.close`). |
| dismissAction | Action | no | — | Fired when closed. Context adds `{}`. |

Behaviours: `role="alert"` for destructive, else `role="status"` (TS). Close hides locally (TS local state); if `visible` is a DataBinding the close writes `false` to it; then fires `dismissAction`. Description has `pr-8` space for the close button.
Bugs not to port: B21 hard-coded blue/amber/green classes.
AT: role per variant; default icon per variant; icon override; close hides and fires action; close writes bound `visible`; child renders.
Size S.

#### C09 Preview

Category media. Source: OB `catalog/files.tsx` Preview, `isPdfSrc`.

| Prop | Type | Req | Default | Description |
|---|---|---|---|---|
| src | DynamicString | no | — | Image or PDF URL / data URI / blob. |
| kind | `auto image pdf` | no | auto | auto: PDF when `src` starts with `data:application/pdf` or its path (without `?` and `#`) ends with `.pdf`. |
| height | number \| string | no | 260 image, 380 pdf | CSS height. |
| caption | DynamicString | no | — | Caption below; also image `alt`. |
| emptyText | DynamicString | no | L-`preview.empty` | Fallback text. |

Behaviours: missing src or image load error shows fallback (icon + emptyText); a new src resets the error (OB `useEffect`). PDF renders an `<iframe title=L-preview.pdfTitle>`. Only `http:`, `https:`, `blob:`, `data:image/*`, `data:application/pdf` are accepted (B31: OB accepts any src).
Bugs not to port: B32 OB hard-coded "Nothing to preview" and "PDF preview".
AT: kind auto detection incl. query string; error fallback and reset on src change; disallowed scheme renders fallback; iframe title localized.
Size S.

#### C47 Avatar

Category content (D24). Source: OB `catalog/content.tsx` Avatar (`hashName`, `initialsOf`), `contracts.ts` `AvatarProps`.

| Prop | Type | Req | Default | Description |
|---|---|---|---|---|
| name | DynamicString | no | "" | Person name. Initials (first letters of up to two words, upper-cased) and `aria-label`/`alt`. |
| src | DynamicString | no | — | Image URL. Same scheme allowlist as C02. |
| size | `sm md lg` (24/32/40 px) | no | md | OB used a pixel number (default 28). |

Behaviours to port: with `src` render `<img alt=name>`, on load error fall back to initials; without `src` render initials on a background colour `--chart-((hash(name) % 6) + 1)` with a contrasting foreground; no name and no image renders the `person` icon; font size 40 % of the box.
AT: initials for one, two, three words; colour stable for the same name; image error falls back to initials; empty name shows the icon; `aria-label`.
Size S.

#### C48 Progress

Category feedback (D24). Source: OB `catalog/content.tsx` Progress, `contracts.ts` `ProgressProps`.

| Prop | Type | Req | Default | Description |
|---|---|---|---|---|
| value | DynamicNumber | no | 0 | Fraction 0..1, clamped. Non-finite → 0. |
| indeterminate | DynamicBoolean | no | false | Animated bar, no `aria-valuenow`. |
| label | DynamicString | no | — | Text above the bar; also the accessible name. |
| tone | Tone | no | info | Bar colour token. OB `accent` → `info`. |
| showValue | boolean | no | false | Locale percent (F3) next to the label. |

Behaviours: `role="progressbar"`, `aria-valuemin=0`, `aria-valuemax=100`, `aria-valuenow` = rounded percent; indeterminate animation disabled under `prefers-reduced-motion`.
AT: clamping; percent text cs/en; indeterminate omits `aria-valuenow`; tone class uses tokens; bound value updates.
Size S.

#### C49 MoneyField

Category input. Source: none (Omnibus money and exact decimals, `money(scale)` as a scaled INTEGER with an ISO 4217 currency). Builds on the C20 exact decimal mode and imports its code (`number-input.ts`, `useNumberInput.ts`).

| Prop | Type | Req | Default | Description |
|---|---|---|---|---|
| label | DynamicString | yes | — | Label of the amount input (FB). |
| value | DataBinding | yes | — | 2W. `{amount, currency}`: `amount` the canonical decimal string with exactly `scale` digits, `currency` an ISO 4217 code; `null` while the amount is empty. |
| scale | integer 0–6 | no | 2 | Fraction digits of the amount, rounded half-up. |
| currencies | string[] (ISO 4217, unique, ≥ 1) | no | [defaultCurrency] | Codes in the picker; with one code there is no picker. |
| defaultCurrency | string (ISO 4217) | no | currencies[0], else CZK | Used while the value has no currency. |
| min / max | number | no | — | Exact implicit bounds check (L-`form.numberRange`/`numberMin`/`numberMax`). |
| selectAllOnFocus | boolean | no | true | As C20. |
| FB props | | | | `required`, `disabled`, `readOnly`, `placeholder`, `hint`, `error`, `hideLabel`, `autofocus`, `excludeFromSubmit`, `changeAction`, `enterBehavior`, `enterAction`, `escapeAction`, `@checks`. |

Commit: blur, Enter, picking a currency (with an amount).
Behaviours: the amount input behaves as C20 in decimal mode (typing writes every amount that parses, blur and Enter evaluate, expressions exact). The write is one `{amount, currency}` object at the bound path, never two updates. Empty text writes `null` to the whole value, so `required` and the Form value path stay on the object. Picking a currency with an amount writes and commits `{amount, newCurrency}`; with an empty amount it changes only the local selection and the next amount write carries it. A currency of the value that is not in `currencies` is shown, kept and put first in the picker (one console warning). Text that does not parse stays visible after blur, writes `null` and fails the implicit check L-`money.invalidAmount` until the next edit. Blurred, the amount shows with the locale's currency symbol (cs `1 234,50 Kč`, en `CZK 1,234.50`, `€1,234.50`): a deliberate exception to D34 for this component only, required by Omnibus's money fields; C20 `currency` keeps the ISO code. Focused, the plain ungrouped locale form (`1234,50`). The picker (Radix select, the `ui/select` primitives as C25) sits right of the input; its accessible name is L-`money.currencyFor(label)` (L-`money.currency` without a label); it is not rendered with one currency or in readOnly, and disabled with the field. readOnly keeps the input focusable and copyable and writes nothing. FieldShell, `useField`, required marker, messages and ARIA as C20; the Form treats it as a field frame component. Exchange rates are out of scope.
AT: cs `1234,5` writes `{amount: "1234.50", currency: "CZK"}` and blur shows `1 234,50 Kč`; en display `CZK 1,234.50`; `0.1+0.2` Enter writes `0.30`; switching the currency with an amount writes and fires `changeAction`, with an empty amount writes nothing; one currency has no picker; readOnly has no picker and writes nothing; `1,23,4` keeps the text, writes `null` and shows the message (cs, en); exact `min`/`max` messages after blur; required marker and message; picker name in cs and en; a Form submit carries the object.
Size M.

#### C50 LineItems

Category input. Source: none (Omnibus: editable line items saved with their header). Builds on the C20 and C49 number code (`number-input.ts`), the C25 select primitives, the C27 search list and the C37 dnd model (`insertionIndex`). Paging of rows is out of scope; the Omnibus wiring is outside the library.

| Prop | Type | Req | Default | Description |
|---|---|---|---|---|
| label | DynamicString | yes | — | Caption of the grid (FieldShell label, `aria-labelledby` of the grid). |
| value | DataBinding | yes | — | 2W. Array of row objects keyed by column `key`; every change writes the whole new array. A non-array shows as no rows. |
| columns | LineItemsColumn[] (≥ 1, literal) | yes | — | See below; a column with an invalid or repeated key or an unknown type is skipped with one console warning. |
| newRow | object | no | {} | Values a new row starts with (deep-copied). |
| minRows | integer ≥ 0 | no | 0 | Remove disabled at this count; fewer rows fail L-`lineItems.minRows`. |
| maxRows | integer ≥ 1 | no | — | Add (button and Enter) disabled at this count; more rows fail L-`lineItems.maxRows`. |
| reorderable | boolean | no | true | Grip per row: drag, or Alt+ArrowUp / ArrowDown. |
| addLabel | DynamicString | no | L-`lineItems.addRow` | Text of the add button. |
| changeAction | Action | no | — | After every committed change, context `op` plus: `cell` → `rowIndex`, `key`, `value`; `add` → `rowIndex`; `remove` → `rowIndex`; `move` → `from`, `rowIndex` (new index). 0-based. |
| FB props | | | | `required` (at least one row), `disabled`, `readOnly`, `hint`, `error` (the grid as a whole), `hideLabel`, `excludeFromSubmit`, `@checks`. |

LineItemsColumn: `key` (`^[A-Za-z_][A-Za-z0-9_]*$`, the last pointer segment), `title`, `type` (`text`, `number`, `money`, `select`, `combobox`, `date`, `readonly`), `width` (px number or `"<n>px"`), `required`, `min`/`max` (text length; number and money value compared exactly; date `YYYY-MM-DD`), `valueKind` (`number` | `decimal`, number columns), `scale` (0–6, default 2), `currency` (ISO 4217, default CZK), `options` (Options, select and combobox), `searchAction` and `minQueryLength` (combobox, as C27), `format` (`text`, `number`, `decimal`, `money`, `date`; readonly columns), `align` (`start` | `end`; default `end` for numeric columns).

Cell values: text a string (`null` when emptied); number a JSON number, or with `decimal` the canonical decimal string with exactly `scale` digits; money `{amount, currency}` (C49 shape) or `null`; select and combobox the option value; date `YYYY-MM-DD`; readonly is never written by the client.

Commit: blur or Enter of a text, number, money or date cell (when the value differs from the value at focus), a pick of a select or combobox cell, add, remove, move.
Behaviours: a `<table role="grid">` with a header row (grip, row number and actions headers carry sr-only text), one row per element, an empty-state row (L-`lineItems.empty`) and an add button below. Every cell registers with the nearest Form (RF4) under the id `<componentId><scope>/<row key>/<key>` (the row's stable key, not its index) and the JSON Pointer of its value (`/form/lines/2/qty`), so its implicit checks (required → L-`form.requiredMessage`; text length L-`lineItems.textMin`/`textMax`; number and money bounds exactly, L-`form.numberMin`/`numberMax`/`numberRange`; date L-`lineItems.dateMin`/`dateMax`; text that does not parse L-`lineItems.invalidNumber`) block a submit and focus the first invalid cell, an errors map entry at the pointer shows under that cell (not as unmatched) and turns stale on the next edit (errors belong to the row: a removed row takes them away, a moved one keeps them, §5.6.5), and a cell blur or edit turns the Form `touched`/`dirty` (G1). The grid registers at the array's pointer for `required`, `minRows`, `maxRows`, `checks` and a server error of the array itself. Number and money cells use the C20/C49 parsing and formatting (expressions evaluated on blur or Enter, blurred text grouped, money with the currency symbol as C49). Add, remove and move send `changeAction` first and then notify the Form (§5.8 order); the polite live region announces L-`lineItems.rowAdded`/`rowRemoved`/`movedTo`. Drag and drop stays within the grid (a per-instance drag, not the page drag store) and reorders locally. readOnly (own or from the Form): editors read-only and focusable, select/combobox cells show their text in a read-only input, no grip, remove or add, nothing written or sent. disabled: editors and row buttons disabled.
Keyboard: Tab / Shift+Tab follow the DOM (grip, cells, remove of each row); ArrowUp / ArrowDown in a text, number or money cell focus the same column of the previous / next row (date, select and combobox keep their own arrow keys); Alt+ArrowUp / ArrowDown on a grip or a cell moves the row and keeps the focus on it; Enter commits a cell and on the last row adds a row (never submits the Form); Escape restores the value the cell had when it gained focus and commits nothing.
Accessibility: cell editors are named L-`lineItems.cellLabel` (`{column}, row {n}`) with `aria-invalid`, `aria-required` and `aria-describedby` of their message; grips L-`lineItems.moveRow` described by L-`lineItems.moveHint`; remove buttons L-`lineItems.removeRow`.
AT: add with the button and Enter on the last row, `newRow` copied, focus on the new row, `maxRows`; remove and `minRows`; Alt+Arrow and drag-and-drop moves; text writes; cs decimal `1234,5` → `"1234.500"` at scale 3 shown `1 234,500`; `0.1+0.2` Enter → `"0.300"`; money `{amount: "1234.50", currency: "CZK"}` shown `1 234,50 Kč`; readonly money display; select and combobox picks, `searchAction` context `{query, rowIndex, key}`; `changeAction` contexts; Arrow, Tab, Escape; Form submit refused by an empty required cell, a value under `min`, `minRows` and `required` without rows; an errors map entry at a cell, stale after an edit; Form `dirty`/`touched`; Form readOnly and disabled.
Size L.

#### C51 Toolbar

Category data. Source: none (Omnibus: one toolbar above every list).

| Prop | Type | Req | Default | Description |
|---|---|---|---|---|
| children | ChildList | yes | — | Leading items (a saved-filter Select and its menu), each at its own width. |
| end | ChildList | no | — | Items after the search (the *Filter* C53 Popover). |
| search | DataBinding (string) | no | — | 2W. A search input (magnifier, `type=search`, clear button L-`toolbar.clearSearch`) between `children` and `end` that takes the free width (12–32 rem). Absent: no own input. |
| searchPlaceholder | DynamicString | no | L-`toolbar.search` | Placeholder and accessible name. |
| searchAction | Action | no | — | 300 ms after the last keystroke, at once on Enter and on clear (Escape clears); context adds `{search}` (trimmed). |

Behaviours: `role="toolbar"` named by `@accessibility.label`, `data-slot="toolbar"`, one row (`flex-nowrap`, `min-h-control`); a field child with `hideLabel` drops its empty label and message slots, so the row is a control high. Inside a C36 `toolbar` slot it reads `TableToolbarContext` (`packages/catalog/src/components/Table/toolbar-context.ts`): `search` in the search position when it has no own, `controls` after `end`, and while `selection` is non-null only the selection (`data-selection="true"`).
AT: order children, search, end, table controls; 2W write per keystroke; searchAction timing and context; Enter, clear, Escape; the context's search, controls and selection; cs and en; axe.
Size M.

#### C52 FilterChips

Category data. Source: none.

| Prop | Type | Req | Default | Description |
|---|---|---|---|---|
| items | DataBinding (`[{value: string \| number, label: string, tone?: Tone}]`) | yes | — | One chip per valid item; empty or missing: nothing renders. |
| removeAction | Action | yes | — | Context adds `{value}`. |
| clearAction | Action | no | — | A trailing link-style button from two chips; adds nothing. |
| clearLabel | DynamicString | no | L-`toolbar.clearFilters` | |

Behaviours: a list named by `@accessibility.label` else L-`toolbar.filters`; a chip is a pill (neutral `bg-secondary`, other tones the soft Badge classes), `data-slot="filter-chip"`, with a remove button L-`toolbar.removeFilter(label)`; Backspace/Delete on it removes; a removed chip hides at once and the focus moves to the next remove button; hidden chips come back when `items` change. Chips wrap.
AT: renders nothing without items; removeAction context; keyboard removal and focus; clear-all from two chips; tones; cs and en; axe.
Size S.

### 4.2 Layout

Spacing decision: the implementation guide recommends a leaf-margin strategy (invisible containers have zero spacing). This catalog uses container gaps (Tailwind `gap-*`) because shadcn components carry no outer margin. Row, Column and List get an optional `gap` (D31).

#### C10 Row

Category layout (basic). Source: SP `Row`; OB `layout.tsx` Row (`gap`, `wrap`).

| Prop | Type | Req | Default | Description |
|---|---|---|---|---|
| children | ChildList | yes | — | Static ids or template. |
| justify | `start center end spaceBetween spaceAround spaceEvenly stretch` | no | start | Main axis. `stretch` gives every child `flex: 1 1 0`. |
| align | `start center end stretch` | no | stretch | Cross axis. |
| gap | `none xs sm md lg` (0/4/8/16/24 px) | no | md | Ext. |
| wrap | boolean | no | false | Ext. |

Behaviours: flex row, full width. Child `weight` n → `flex: n 1 0; min-width: 0`. Template children render once per array item with the item scope (S14); the template array changing length adds or removes nodes keyed by index.
AT: justify/align class mapping for every enum value; weight sets flex-grow; template with 3 items renders 3 children with relative bindings resolved; empty template renders nothing; hidden child (`visible:false`) leaves no gap.
Size S.

#### C11 Column

As C10, vertical, same props, `justify` maps to the vertical axis, plus the optional `dnd` (gap G4). Source of `dnd`: OB `layout.tsx` `DndColumn`, `contracts.ts` `ColumnDnd`, `dndModel.ts`.

| Prop | Type | Req | Default | Description |
|---|---|---|---|---|
| dnd | `{group: string, moveAction?: Action, emptyText?: DynamicString}` | no | — | Ext. Columns with the same `group` are lists whose children can be moved between them. `moveAction` context: drop `{item, from, fromIndex, to, index}`, keys `{item, from, fromIndex, dir}`. A Tabs whose `dropGroups` contains the group is also a target (C14). |

Behaviours of `dnd`: every child listed by id in `children` gets a focusable grip (`button`, L-`dnd.handle`, title L-`dnd.handleHint`) and is dragged by it (HTML5 drag and drop as C37, no new dependency); template children render without a grip and cannot be dragged. Dropping into a Column of the same group dispatches the **target's** `moveAction` with `{item, from, fromIndex, to, index}`: `item` the moved child's id, `from`/`to` the source and target Column ids, `fromIndex` its position in the source `children`, `index` the 0-based slot under the pointer in the target's current `children`, counted before the item is removed (dropping in place gives `fromIndex` or `fromIndex + 1`; the server decides). Alt+ArrowUp/Alt+ArrowDown on a grip dispatch the **source's** `moveAction` with `{item, from, fromIndex, dir: -1 | 1}`; no edge check, the server decides. Nested Columns: the gesture belongs to the innermost Column whose group matches the drag, outer Columns of any group ignore it, so one gesture fires exactly one action; a Column of another group rejects the drag. A C14 Tabs whose `dropGroups` contains the group also accepts the drag on its tab titles and fires its `dropAction`. Nothing moves on the client (X5): the server's answer redraws `children`. A line marks the insertion slot while dragging; an empty Column shows `emptyText` (dashed box, tinted while dragged over) and accepts drops at index 0. A polite status announces the requested move (L-`dnd.movedTo`, `dnd.movedUp`, `dnd.movedDown`). Strings namespace `dnd`. The pure model is shared with C37 (`Kanban/dndModel.ts`). Known limit: a dnd Column inside a template shares its id across instances. A malformed `dnd` (no group) renders a plain Column.
AT as C10, plus: a drop between two Columns of one group fires one target `moveAction` with the pointer `index` and moves nothing locally; drop on an empty Column gives index 0 and shows `emptyText`; Alt+ArrowUp/Down fire the source action with `dir`, plain or Shift+Alt arrows nothing; nested groups fire exactly one action (the inner for its group, the outer for its own); another group is rejected; template children have no grip; insertion line; cs/en grip label and announcement; axe on the full example.
Size S, with `dnd` M.

#### C12 List

Category layout (basic). Source: SP `List`; OB `layout.tsx` List (`emptyText`, `divided`).

| Prop | Type | Req | Default | Description |
|---|---|---|---|---|
| children | ChildList | yes | — | |
| direction | `vertical horizontal` | no | vertical | |
| align | `start center end stretch` | no | stretch | |
| gap | as C10 | no | sm | Ext. |
| divided | boolean | no | false | Ext. Border between items. |
| emptyText | DynamicString | no | — | Ext. Shown when the child list is empty. |

Behaviours: `role="list"`, every child wrapped in `role="listitem"`. Vertical scrolls with `overflow-y: auto` when its parent bounds the height; horizontal scrolls on x with hidden scrollbar and children limited to `max-width: 80%` (guide).
AT: roles; divided borders; emptyText for empty template; horizontal scroll classes.
Size S.

#### C13 Card

Category layout (basic). Source: SP `Card`; TS `ui/card.tsx` (CardHeader, CardTitle, CardDescription, CardContent, CardFooter); OB `layout.tsx` Card (title, subtitle, flush).

| Prop | Type | Req | Default | Description |
|---|---|---|---|---|
| child | ComponentId | yes | — | Single child (wrap several in a Column). |
| title | DynamicString | no | — | Ext. CardTitle. |
| description | DynamicString | no | — | Ext. CardDescription. |
| footer | ComponentId | no | — | Ext. CardFooter content. |
| padding | `default none` | no | default | Ext. `none` = body flush (tables). |

Behaviours: border + `bg-card`; nested cards stay distinct through the border (guide §4).
AT: header rendered only with title/description; footer; flush padding; missing child placeholder.
Size S.

#### C14 Tabs

Category layout (basic). Source: SP `Tabs`; TS `ui/tabs.tsx`; OB Tabs (`value`, `changeAction`, `badge`, `visible` per tab); OB Tabs drop groups (2C.5) for `dropGroups`/`dropAction` (gap G4).

| Prop | Type | Req | Default | Description |
|---|---|---|---|---|
| tabs | `[{title: DynamicString, child: ComponentId, icon?: IconName, badge?: DynamicString, visible?: DynamicBoolean}]` | yes (minItems 1) | — | `icon`, `badge`, `visible` are ext item keys. |
| value | DynamicNumber | no | 0 | Ext. 2W active index into the full array. |
| changeAction | Action | no | — | Ext. Context adds `{value}` (new index). |
| keepMounted | boolean | no | false | Ext. Mount all panes and hide inactive ones with CSS. Default follows the guide (render only the active child). |
| dropGroups | string[] | no | — | Ext. Dnd groups (C11 `dnd.group`) whose items a tab title accepts. Needs `dropAction`. |
| dropAction | Action | no | — | Ext. Context adds `{item, from, fromIndex, tab}`; `tab` indexes the full tabs array. Does not select the tab. |

Behaviours: Radix Tabs, one tab stop, ArrowLeft/ArrowRight/Home/End move and activate. Out-of-range `value` shows index 0 without writing. A hidden active tab falls back to the first visible tab without writing (OB). Many tabs scroll horizontally with hidden scrollbar (TS `ts-form-layout.tsx` TabsList classes). With a non-empty `dropGroups` and a `dropAction`, each tab title accepts an item dragged from a C11 `dnd` Column of one of the groups (other groups are rejected): the title is highlighted while the drag is over it, and a drop dispatches `dropAction` with `{item, from, fromIndex, tab}` without selecting the tab, writing `value` or firing `changeAction` (the server decides). The tab title owns the gesture, so an enclosing dnd Column of the same group does not also fire. There is no keyboard path to drop on a tab (Alt+Arrow on a grip stays the Column's `moveAction`). The model is shared with C11/C37 (`Kanban/dndModel.ts`). Either prop alone changes nothing.
AT: click switches pane and writes bound value; keyboard navigation; changeAction context; badge and icon render; hidden tab not rendered and index fallback; keepMounted keeps inactive DOM; drop on a title fires dropAction with the context; other groups rejected; without both props no target.
Size S.

#### C15 Accordion

Category layout. Source: TS `ui/accordion.tsx` (Radix Accordion, used only in the TS demo).

| Prop | Type | Req | Default | Description |
|---|---|---|---|---|
| items | `[{title: DynamicString, child: ComponentId}]` | yes | — | |
| multiple | boolean | no | false | Several sections open at once. |
| value | DynamicValue (number or number[]) | no | none open | 2W open index (single) or indices (multiple). |
| variant | `default section compact` | no | default | Ext. `section`: headers in the type of a level-4 Text heading, no item border; `compact`: small dense headers (`py-1`, `text-xs`), no item border. The root carries `data-variant`. |

Behaviours: Radix keyboard (Enter/Space toggles, ArrowUp/Down moves between triggers); single mode collapsible (clicking the open item closes it).
AT: toggle writes value; multiple mode array; keyboard; bound value opens sections.
Size S.

#### C16 Modal

Category layout (basic). Source: SP `Modal`; TS `ui/dialog.tsx`; OB `layout.tsx` Modal (bindable `open`, `title`, `closeAction`, width, Esc/backdrop/X close); reference renderer (S17).

| Prop | Type | Req | Default | Description |
|---|---|---|---|---|
| trigger | ComponentId | yes | — | Basic, stays required (D23). Click inside the trigger opens the modal; the trigger's own action still fires (S17). Dialogs the agent opens without a trigger use C46 Window with `modal: true` (D23). |
| content | ComponentId | yes | — | Basic. |
| open | DynamicBoolean | no | false | Ext. 2W. The agent opens or closes the modal by writing the path. |
| title | DynamicString | no | — | Ext. DialogTitle; when absent a visually hidden title = `@accessibility.label` or L-`modal.dialog`. |
| description | DynamicString | no | — | Ext. DialogDescription. |
| size | `sm md lg xl full` | no | md | Ext. max-width 24/32/48/64rem/98vw. |
| dismissible | DynamicBoolean | no | true | Ext. `false` disables Esc, backdrop click and the X. |
| closeAction | Action | no | — | Ext. Fired after a user close (X, Esc, backdrop). Context adds `{}`. |

Behaviours: Radix Dialog: focus trap, focus returns to the trigger, body scroll lock, portal. Desktop centered with dimmed backdrop; below 640px full-width bottom sheet style (guide). A user close writes `open=false` when bound, then fires `closeAction` (OB order). Escape inside an open popover inside the modal closes the popover only (RF10).
Bugs not to port: B33 OB Modal has no focus trap.
AT: trigger click opens; trigger Button action also dispatched; bound open opens/closes from data; Esc/backdrop/X close and write false and fire closeAction; dismissible false blocks them; focus trapped and restored; accessible title present.
Size M.

#### C17 Divider

Category layout (basic). Source: SP `Divider`; TS `widgets/separator-widget.tsx` (centered uppercase label over the rule) and the row-level separator in `ts-form-layout.tsx` (heading `h4` + Separator, `align`).

| Prop | Type | Req | Default | Description |
|---|---|---|---|---|
| axis | `horizontal vertical` | no | horizontal | Basic. |
| label | DynamicString | no | — | Ext. Horizontal only. |
| labelAlign | `start center end` | no | center | Ext. `center` = TS separator widget look (label in `bg-background px-2 text-xs uppercase text-muted-foreground` over the line); `start`/`end` = TS layout separator look (label as `text-sm font-medium text-muted-foreground` heading above the line, aligned). |

Behaviours: `role="separator"` + `aria-orientation`. Vertical divider stretches to the parent height (needs Row `align: stretch`). `py-2` vertical rhythm (TS).
AT: role/orientation; label positions; vertical height.
Size S.

#### C53 Popover

Category layout. Source: none; the Radix popover of `ui/popover.tsx`.

| Prop | Type | Req | Default | Description |
|---|---|---|---|---|
| label | DynamicString | yes | — | Trigger text. |
| icon | IconName | no | — | Before the text. |
| count | DynamicNumber | no | — | A badge when > 0; the trigger's name becomes `label (count)`. |
| variant | Button variants | no | outline | |
| content | ComponentId | yes | — | The panel's content. |
| open | DataBinding (boolean) | no | — | 2W; a user close writes false, then fires closeAction. |
| closeAction | Action | no | — | After a user close (Escape, outside click, trigger); not on an agent close. |
| align | `start center end` | no | start | |
| width | integer ≥ 120 | no | 520 | px, capped to the viewport. |

Behaviours: the panel is portalled into the current overlay layer, `role="dialog"` named by `@accessibility.label` else the label, `data-slot="popover-content"` with `data-popover-panel`; Radix moves the focus to the first focusable inside and back to the trigger. The dropdowns of the fields inside (Select, Combobox, DateTimeInput, RelationshipPicker, MultiSelect) are nested Radix layers, so choosing an option keeps the panel open and the first Escape closes only them. React key and click events in the panel do not bubble to the trigger's ancestors.
AT: open write, agent close without closeAction, Escape and outside click with closeAction after the write, focus in and back, count name, the four nested dropdowns, Escape order, axe.
Size M.

#### C54 AsideLayout

Category layout. Source: none (Omnibus: a record form with its activity and history panel).

| Prop | Type | Req | Default | Description |
|---|---|---|---|---|
| child | ComponentId | yes | — | The main area; takes the free width. |
| aside | ComponentId | yes | — | The panel. Hidden (`visible` false): the main area alone at full width. |
| asideWidth | integer ≥ 120 | no | 360 | px, beside the main area. |
| breakpoint | integer ≥ 0 | no | 1280 | Window width in px (`matchMedia('(min-width: Npx)')`, live on resize) from which the panel stands beside the main area; below it the panel is under the main area at full width. |
| collapsed | DynamicBoolean | no | false | 2W. Beside the main area, a collapsed panel is a thin rail with an expand button. Below it the panel never collapses. |
| collapsible | boolean | no | true | A collapse button at the panel's top (beside only). |
| title | DynamicString | no | — | Ext. The panel's heading (`data-slot="aside-layout-title"`), beside the main area in one row with the collapse button (`data-slot="aside-layout-head"`, `items-center`); collapsed only the expand button shows; below, the panel's first line. |

Behaviours: `data-slot="aside-layout"` with `data-placement="side|below"` and `data-collapsed` (present while collapsed), named by `@accessibility.label` (`role="group"`); main `data-slot="aside-layout-main"` (`min-w-0`, `flex-1` beside), panel `data-slot="aside-layout-aside"`. Neither the wrapper nor the main area sets `overflow`, so a sticky Form footer in the main area keeps sticking to the scrolling ancestor; beside, the panel is `shrink-0`, `asideWidth` wide, `position: sticky; top: 0` with `max-height: 100vh` and its own vertical scroll. The collapse and expand buttons (`aria-expanded`) are named L-`asideLayout.collapse` / L-`asideLayout.expand`; a collapsed panel stays mounted, hidden.
AT: both placements from the window width and a live resize, asideWidth, the collapse and expand writes, the bound read, never collapsed below, collapsible false, hidden aside, no overflow on the wrapper or main, cs and en names, axe.
Size S.

### 4.3 Actions

#### C18 Button

Category action (basic). Sources: SP `Button`; TS `widgets/button-widget.tsx` (variant, icon, iconOnly, w-full), TsForm bottom bar (`TsButton`: variant, type, confirmation, disabled, hidden, position; spinner while `isSubmitting`), `ts-form-confirmation-dialog.tsx`, `ts-form/index.tsx` (`handleButtonClick`, `handleConfirmationAction`, `renderButtons`), `types.ts` (`TsConfirmation`), `utils.ts getButtonVariantClasses`; OB `inputs.tsx` Button (loading, tooltip, size, block).

| Prop | Type | Req | Default | Description |
|---|---|---|---|---|
| child | ComponentId | yes | — | Basic. Usually Text, Icon, or a Row of Icon + Text. |
| action | Action | yes | — | Basic. |
| variant | `default primary borderless secondary outline ghost destructive success warning info link` | no | default | Basic enum widened (X2, D20). `default` = shadcn `outline`-like neutral, `primary` = shadcn default (theme primary), `borderless` = ghost. TS `danger` → `destructive`. |
| @checks | CheckRule[] | no | — | Basic. Any failing check disables the button (S9); the first message is the tooltip of the disabled button. |
| disabled | DynamicBoolean | no | false | Ext. |
| loading | DynamicBoolean | no | false | Ext. Spinner, `aria-busy`, disabled. |
| size | `sm md lg icon` | no | md | Ext. `icon` = square icon-only (TS `iconOnly`). |
| block | boolean | no | false | Ext. Full width. Inside a Form grid cell defaults to true unless `size: icon` (TS in-form button `w-full`). |
| tooltip | DynamicString | no | — | Ext. Radix Tooltip, also on disabled buttons. Required in practice for icon-only buttons. |
| confirmation | `{title: DynamicString, text: DynamicString, buttons?: ConfirmationButton[]}` | no | — | Ext. Port of `TsConfirmation` 1:1 including custom buttons and positions (D32). Without `buttons` (or with an empty array) the dialog shows the default pair, both `right`: `{label: L-common.cancel, variant: "default"}` then `{label: L-common.confirm, variant: "primary", confirm: true}`. |
| formRole | `submit cancel reset none` | no | none | Ext. Meaning inside a Form (§5). Outside a Form only `submit` matters: none. |
| shortcut | string | no | — | Ext. Keyboard shortcut, e.g. `mod+k` (`mod` = Ctrl, or Cmd on macOS; modifiers `mod ctrl meta alt shift` joined with `+`, `mod++` names the plus key). A document keydown runs the action exactly like a click (confirmation, Form roles included) and prevents the browser default; ignored while the button is disabled, failing checks, loading or pending, hidden (`visible: false` unmounts it), its own confirmation is open, or a modal overlay (Modal, modal Window, AlertDialog) that does not contain the button is open. A shortcut without Ctrl, Cmd or Alt does not fire while typing in an input. Shown in the tooltip (`Tooltip (Ctrl+K)`, `⌘K` on macOS; the shortcut alone without `tooltip`; a failing check message still wins) and in `aria-keyshortcuts` (`Control+K` / `Meta+K`). An invalid value warns once and is ignored. OB `inputs.tsx` Button `shortcut`. |

`ConfirmationButton` (TS `TsConfirmation.buttons[]`):

| Key | Type | Req | Default | Description |
|---|---|---|---|---|
| label | DynamicString | yes | — | Button text (TS `label`). |
| variant | Button `variant` enum | no | default | Same classes as the Button `variant` (TS `getButtonVariantClasses`). |
| confirm | boolean | no | false | `true`: closes the dialog and dispatches the parent Button `action` with the click-time context (TS `handleConfirmationAction` with `pendingData`). Several confirm buttons all run the parent action. |
| position | `left center right` | no | right | Footer group (TS `position`, missing = right). |
| action | Action | no | — | Only for `confirm` not true: dispatched on click with its context resolved at click time, then the dialog closes. Without it a non-confirm button only closes the dialog (TS cancel). Ignored when `confirm` is true. TS declared a string `action` per dialog button but never emitted it, so dispatching it is new behaviour (Q22, default: dispatch). |

Actions: `action` dispatch. Context = author context; inside a Form with `dataPath`, `submit`/`cancel`/`reset` roles add `data` (§5.5) unless the author context already has `data`. Replaces TS `onAction(action, data)`, TS `form-field-action` from in-form buttons, OB `api.fire()`.
Checks: spec Button checks (disable). Form validation for `formRole: submit` is separate (§5.4).
Behaviours to port: confirmation opens AlertDialog (`max-w-2xl`, header with title and description); footer `flex flex-row items-center justify-between gap-2 w-full` with three `flex items-center gap-2` groups left, center, right, each holding its buttons in array order (TS `ts-form-confirmation-dialog.tsx`); the parent action context is resolved at click time and reused on confirm (TS `pendingData` captured at click); a non-confirm button closes without dispatching the parent action; Esc closes and dispatches nothing; dialog buttons are never disabled and never show the pending spinner (TS `isConfirmation`), the parent Button shows pending after a confirm; focus returns to the Button on close. Pending state: after dispatch the button shows a spinner, `aria-busy="true"` and is disabled until the dispatch promise settles (makes TS `isSubmitting` real; TS `proceed` was synchronous so it never showed). Contrast: text colour set on the button so child Text/Icon inherit (guide §4). Icon-only button without `@accessibility.label` and without `tooltip` warns. Shortcut: a matching keydown activates the button like a click unless it is blocked or under an open modal.
Bugs not to port: B5 TS `TsButton.icon` declared, not rendered (here icons are child components); B21 hard-coded variant colours; TS free-string `position` values other than left/center/right rendered nothing (schema enum here).
AT: click dispatches action with resolved context; disabled/checks failing blocks click; failing check tooltip; loading; pending spinner until promise resolves and double click sends one action; confirmation: a `confirm` button dispatches the parent action with click-time data even if data changed while open; a non-confirm button without `action` and Esc dispatch nothing; a non-confirm button with `action` dispatches only that action; buttons render in the left/center/right groups in array order with their variants; default pair from L-`common.cancel`/`common.confirm` in cs and en; focus returns to the Button; variant classes; child inherits colour; block in Form cell; `mod+k` runs the action, not when disabled or under an open modal, a Button inside the modal still runs; tooltip and `aria-keyshortcuts` show the shortcut.
Size M.

### 4.4 Inputs

All inputs take FB (§2.1). "Commit" below defines when `changeAction` fires.

#### C19 TextField

Category input (basic). Sources: SP `TextField`; TS `widgets/text-widget.tsx` (text, password), `widgets/textarea-widget.tsx`; TS `utils.ts handleFieldKeyDown`.

| Prop | Type | Req | Default | Description |
|---|---|---|---|---|
| label | DynamicString | yes | — | Basic. |
| value | DynamicString | yes | — | Basic. 2W, written on every keystroke (S13). |
| variant | `shortText longText number obscured` | no | shortText | Basic. TS `text` → shortText, `password` → obscured, `textarea` → longText. `number` writes the typed string (S17); use C20 for typed numbers. |
| rows | number | no | 3 | Ext. longText rows (TS `DEFAULT_TEXTAREA_ROWS`). |
| inputType | `text email tel url search` | no | text | Ext. HTML type for shortText (keyboard on mobile). |
| icon | IconName | no | — | Ext. Decorative icon inside the input at its start; not for longText. |
| selectAllOnFocus | boolean | no | true; false for longText | Ext. TS default "anything but false" for text, `true`-only for textarea. |
| maxLength | number | no | — | Ext. Native `maxlength`. |
| plain | boolean | no | false | Ext. The label and the value as body text (`data-slot="text-field-plain"`, no input box), the field frame and the Form membership kept; implies readOnly. Empty: the `placeholder` muted, else a muted em dash (`data-empty`). |
| valueAction | Action | no | — | Ext. With `plain` and a non-empty value the value is a link-styled button (`data-slot="text-field-value-action"`, named by the label and the value) that fires it; context adds `{value}`. |
| shortcut | string | no | — | Ext. A `mod+k`-style chord (the Button syntax) that focuses the field and selects its text, also from another field; ignored under an open modal and for longText. A hint `<kbd data-slot="text-field-shortcut">` (`Ctrl+K`, `⌘K` on macOS) stands at the end of the empty unfocused input, the input carries `aria-keyshortcuts`. A field that is not laid out sends `a2ui-reveal` (bubbling) first and takes the focus a frame later. |

Commit: blur or Enter, when the value differs from the value at focus.
Behaviours to port: internal mirror state synced from external value when it differs (TS); select-all on focus via `setTimeout(select, 0)` and on click when not yet focused; obscured: eye toggle ghost icon button at the right (`pr-10` on input), sr-only L-`form.showPassword`/`form.hidePassword`, hidden when readOnly or disabled, toggling keeps the caret; longText: Enter inserts a newline, Ctrl/Cmd+Enter runs the Enter behaviour (K1); readOnly `tabIndex` stays 0 (B12).
Bugs not to port: B10 Escape clears and emits cancel by default (K2); B11 Enter "submit" bypasses validation (K1).
AT: typing writes each keystroke to the bound path and a bound Text updates live; external update while unfocused replaces text, while focused keeps draft; variant obscured toggle and labels; longText rows and Ctrl+Enter; `regex` check error after blur; required asterisk and sr-only; changeAction once on blur after change, not on blur without change; selectAllOnFocus; Enter in Form submits only after client checks pass (K1, D18); Escape does not clear the field (D18).
Size M.

#### C20 NumberField

Category input. Sources: TS `widgets/number-widget.tsx`, `utils.ts evaluateMath, parseNumericValue, formatNumericValue`; OB `renderer/format.ts parseNumberInput, formatNumberInput`.

| Prop | Type | Req | Default | Description |
|---|---|---|---|---|
| value | DynamicNumber | no | null | 2W. Number or `null` when empty; with `valueKind: decimal` the canonical decimal string (`"1234.50"`) or `null`. |
| valueKind | `number` \| `decimal` | no | number | `decimal`: exact decimal string, no floating point. |
| scale | integer 0–6 | no | 2 | Fraction digits of a decimal value (only with `valueKind: decimal`), rounded half-up. |
| min | number | no | — | Implicit `numeric` check, message L-`form.numberRange`/`numberMin`/`numberMax`. |
| max | number | no | — | As min. |
| decimals | number | no | display min 0 / max 2 | TS `roundTo`: display fraction digits; the stored value is not rounded. |
| currency | string (ISO 4217) | no | — | Display as currency (F4) when blurred. |
| unit | DynamicString | no | — | Suffix text inside the field (e.g. `kg`). |
| selectAllOnFocus | boolean | no | true | TS default. |

Commit: blur, Enter.
Exact decimal mode (`valueKind: "decimal"`, for Omnibus money and exact decimals): the data model holds the canonical decimal string, `-?digits` plus `.` and exactly `scale` fraction digits (`"1234.50"`, `"7"` at scale 0), never `-0`. Parsing (`number-input.ts` `parseLocaleDecimal`, on `runtime/format.ts` `parseNumberParts`, the same separators as B13), formatting (`formatLocaleDecimal`, the integer part through Intl as a BigInt, exact for any size), rounding (half away from zero: `1.005` → `1.01`, `-1.005` → `-1.01`) and the math expressions (`evaluateDecimal`, the same tokens and precedence on exact BigInt rationals: `0.1 + 0.2` → `"0.30"`; `^` needs an integer exponent up to 64) never go through `Number`. An external value is normalized for display (`"12.5"` shows `12,50`) and not written back; a number literal is converted. `min`/`max` compare exactly (BigInt) through an implicit check with a literal condition; the message shows the bound with at least `scale` digits. `decimals` is ignored; `currency` shows the ISO code (D34). The input state machine is `NumberField/useNumberInput.ts`, shared with C49.
No `step` prop, no ArrowUp/ArrowDown stepping and no spinner buttons (D33). TS declared `step` only through the shared `TsFieldNumericRange` mixin and the number widget never read it (B6); rounding is `decimals` (TS `roundTo`), so `step` has no other meaning here. ArrowUp/ArrowDown keep the browser default of a text input.
Behaviours to port: text input `inputMode="decimal"`, right aligned `tabular-nums`; blurred shows locale formatted value (grouping, F2); focused shows the plain locale form without grouping (OB `formatNumberInput`); input filter keeps only digits, space, `.`, `,`, `+ - * / ^ ( )`; while typing a value that parses (number or expression) is written immediately, empty text writes `null` immediately (TS reason: focusout ordering); blur evaluates and writes; Enter evaluates: if the text was an expression (`displayValue !== formatted && displayValue !== String(num)`) it only writes and reformats, no Enter behaviour; otherwise Enter behaviour (K1). Expression evaluator: TS `evaluateMath` shunting-yard with precedence + − 1, * / 2, ^ 3, unary minus/plus at start or after `(`, result rounded to 1e-12, must leave exactly one value, non-finite rejected; no `eval`. External value changes update the display only when not focused and when they differ from the last own commit (TS `lastCommittedValueRef` logic).
Bugs not to port: B13 parse replaces only the first comma and breaks en grouping `1,234.5` (use locale-aware parse: accept the locale decimal separator, accept `.` as decimal in cs, accept group separators only in 3-digit groups, then expressions); B14 `aria-valuemin/max` on a textbox (invalid ARIA); B6 min/max not enforced (now checks).
AT: cs: type `1234,5` → value 1234.5, blur shows `1 234,5`; en: `1,234.5` → 1234.5; expression `2*(3+4)` Enter writes 14 and does not submit; second Enter submits; `abc` stripped; empty writes null; min/max check messages after blur; decimals display; currency display (ISO code, F4); external update while focused ignored, after blur applied; Escape does not clear the field (D18); ArrowUp/ArrowDown do not change the value and no spinner button is rendered (D33).
Size M.

#### C21 Slider

Category input (basic). Sources: SP `Slider`; TS `widgets/slider-widget.tsx`.

| Prop | Type | Req | Default | Description |
|---|---|---|---|---|
| value | DynamicNumber | yes | — | Basic. 2W. |
| max | number | yes | — | Basic. TS default 100 not applicable (required). |
| min | number | no | 0 | Basic. |
| step | number | no | 1 | Ext. |
| steps | integer ≥ 1 | no | — | Basic. Number of divisions of the range; the step is `(max - min) / steps` and wins over `step`. |
| showValue | boolean | no | false | Ext. Value text next to the label. |
| unit | DynamicString | no | — | Ext. Suffix in tooltip and value text. |

Commit: pointer release / key up (Radix `onValueCommit`).
Behaviours: Radix Slider, keyboard arrows/PageUp/PageDown/Home/End. Value written during drag (S13, D29; TS wrote on release only). Tooltip with the value above the thumb on hover and drag, positioned at the percentage, hidden 300 ms after commit (TS); value formatted with the locale (F2). Error colours the thumb destructive. `null` value displays at `min` without writing. `aria-label` = label.
AT: drag/keys write value; changeAction once on commit; tooltip on hover; readOnly blocks; bounds respected; checks on value.
Size S.

#### C22 CheckBox

Category input (basic). Sources: SP `CheckBox`; TS `widgets/checkbox-widget.tsx`.

| Prop | Type | Req | Default | Description |
|---|---|---|---|---|
| label | DynamicString | yes | — | Inline label to the right, clickable. |
| value | DynamicBoolean | yes | — | 2W. |

Commit: each toggle. FB `placeholder`, `enterBehavior` do not apply; Space toggles (Radix).
Behaviours: Radix Checkbox centred on the inputs beside it, label `font-normal cursor-pointer`, destructive label when error, ` *` appended when required (TS). In a Form row the external label slot stays empty (TS `WIDGETS_WITHOUT_EXTERNAL_LABEL`) for alignment. `required: true` means must be checked (X4).
AT: click label toggles; bound value; required must-be-true check; readOnly blocks; disabled.
Size S.

#### C23 Switch

Category input. Source: TS `widgets/switch-widget.tsx`. Props, behaviour and AT as C22 with Radix Switch (`role="switch"`, `aria-checked`). Kept separate from CheckBox to mirror the TS widget type (D24). Size S.

#### C24 ChoicePicker

Category input (basic). Sources: SP `ChoicePicker` + guide; reuses C25/C26 internals; OB `inputs.tsx` ChoicePicker (chips/segmented reference).

| Prop | Type | Req | Default | Description |
|---|---|---|---|---|
| options | `[{label: DynamicString, value: string}]` | yes | — | Basic. String values only (S15). |
| value | DynamicStringList | yes | — | Basic. 2W. Always an array; mutuallyExclusive writes `[v]` (S17). |
| label | DynamicString | no | — | Basic. |
| variant | `mutuallyExclusive multipleSelection` | no | mutuallyExclusive | Basic. |
| displayStyle | `checkbox chips` | no | checkbox | Basic. |
| filterable | boolean | no | false | Basic. Search input, case-insensitive substring on labels. |

Behaviours: `checkbox` style renders the dropdown form (guide prefers a dropdown): mutuallyExclusive = C25-style popover list that closes on select; multipleSelection = C26-style chips trigger with checkmarked list that stays open. `chips` style renders a wrapping row of toggle chips (`aria-pressed`), mutuallyExclusive behaves like a radio group (selecting one deselects others, `role="radiogroup"` with `role="radio"` chips). `filterable` shows the search box in the dropdown, or above the chips.
AT: each variant × displayStyle; writes arrays; filter; checks `length min 1`; bound options labels via DynamicString.
Size M.

#### C25 Select

Category input. Source: TS `widgets/select-widget.tsx`.

Option type used by C25–C29: `Option = {label: DynamicString, value: string | number | boolean, disabled?: boolean, description?: DynamicString}`. `options` accepts `Option[]`, `string[]` shorthand (label = value) or a DataBinding to such an array.

| Prop | Type | Req | Default | Description |
|---|---|---|---|---|
| options | Option[] \| string[] \| DataBinding | yes | — | |
| value | DynamicValue (scalar) | no | null | 2W. Original typed option value is written (D11). |
| placeholder | DynamicString | no | L-`form.selectPlaceholder` | |
| clearable | boolean | no | false | Adds a clear item at the top of the list (writes `null`). New, D31. |

Commit: on select.
Behaviours: Radix Select (Space/Enter/Arrow opens, typeahead, Escape closes); internal item keys are option indices so values of any type round-trip; readOnly forces closed and pointer-events none (TS `open={readOnly ? false : undefined}`); trigger id `<id>-select`; value not among options shows the raw value in muted text.
Bugs not to port: B7 values coerced with `String()` (numbers/booleans lost).
AT: select writes typed number/boolean; string[] shorthand; disabled option; readOnly cannot open; placeholder; unknown value displayed; clearable writes null; required check.
Size S.

#### C26 MultiSelect

Category input. Source: TS `widgets/multi-select-widget.tsx`.

| Prop | Type | Req | Default | Description |
|---|---|---|---|---|
| options | as C25 | yes | — | |
| value | DynamicValue (array) | no | [] | 2W. Typed values. |
| placeholder | DynamicString | no | L-`form.selectPlaceholder` | Trigger placeholder; search placeholder is L-`form.searchPlaceholder`. |
| notFoundMessage | DynamicString | no | L-`form.notFound` | |
| allowCustom | boolean | no | false | Custom strings via "+ text" item when the search has no match. |

Commit: each toggle.
Behaviours to port: trigger div `role="combobox"`, `aria-expanded`, `aria-controls`, tabIndex 0 (−1 when disabled), Enter/Space toggles the popover, click toggles; selected values as secondary Badges with remove control (keyboard Enter/Space) that stops propagation; chevron hidden when readOnly; Popover `modal`; on open focus moves to the search input; Escape with search text clears the search only, second Escape closes; cmdk custom filter = case-insensitive substring; checkmark per selected item; custom item `+ {text}` added on mousedown (trimmed, no duplicates), clears search and closes; chip label falls back to the raw value.
Bugs not to port: B15 chip remove is a `span role=button` without accessible name (use `<button aria-label=L-form.removeItem(label)>`); B16 cmdk item `value` = label, duplicate labels collide (use the index key with the label as keywords).
AT: toggle add/remove; chip remove by keyboard; Escape two-stage; custom value; typed values preserved; readOnly; `length` check.
Size M.

#### C27 Combobox

Category input. Sources: TS `widgets/combobox-widget.tsx`; OB `inputs.tsx` Combobox (`searchAction`, `loading`, 300 ms debounce, no clobbering of typing).

| Prop | Type | Req | Default | Description |
|---|---|---|---|---|
| options | as C25 | yes | — | Bound when server search is used. |
| value | DynamicValue (scalar) | no | null | 2W. |
| placeholder | DynamicString | no | L-`form.selectPlaceholder` | |
| notFoundMessage | DynamicString | no | L-`form.notFound` | |
| allowCustom | boolean | no | false | Item L-`form.customValueAdd(text)` when no option label equals the search (case-insensitive). Writes the typed string. |
| clearable | boolean | no | false | Clear button inside the trigger, writes `null`. |
| searchAction | Action | no | — | Server search. Context adds `{query}`. Debounced 300 ms. Local filtering is off; options are shown as bound. |
| loading | DynamicBoolean | no | false | Spinner in the list while searching. |
| minQueryLength | number | no | 1 | Server search fires only from this length. |
| openAction | Action | no | — | Ext. While a value is selected, an icon button (`openInNew`, `data-slot="combobox-open"`, L-`combobox.open`) inside the trigger, left of the clear button with room reserved, fires it; context adds `{value}` (the selected value). Read-only (own or the Form's) with a value: the selected label is a link (`data-slot="combobox-open-link"`, named by the label and the text) that fires it, in place of the trigger. Disabled: nothing extra. |

Commit: on select.
Behaviours to port: trigger Button `variant=outline`, `role="combobox"`, label of the selected option or raw value, placeholder otherwise, chevron; popover with search input autofocused; select closes and clears search; Escape with search clears the search first; clear X button visible on hover and on focus-within (TS: hover only), `aria-label` L-`form.clear`; readOnly: popover closed, no chevron, `pr-3`.
Bugs not to port: B6 `selectAllOnFocus` declared, unused (dropped); B16 label-based option lookup (duplicate labels pick the wrong value); clear button not keyboard reachable.
AT: select writes typed value; custom value; clear; searchAction fires once after 300 ms with the latest query, not below minQueryLength; options update from server while typing keep the typed text; loading indicator; Escape two-stage.
Size M.

#### C28 RadioGroup

Category input. Source: TS `widgets/radio-widget.tsx`.

| Prop | Type | Req | Default | Description |
|---|---|---|---|---|
| options | as C25 | yes | — | |
| value | DynamicValue (scalar) | no | null | 2W. |
| orientation | `vertical horizontal` | no | vertical | TS: vertical only. |

Commit: on select.
Behaviours: Radix RadioGroup roving focus, arrows select; item ids `<id>-<index>`; labels clickable, destructive when error; autofocus focuses the checked item (TS).
Bugs not to port: B7 string coercion.
AT: arrow keys change value; typed values; disabled option; readOnly.
Size S.

#### C29 ButtonGroup

Category input. Source: TS `widgets/button-group-widget.tsx` (segmented and `process`).

| Prop | Type | Req | Default | Description |
|---|---|---|---|---|
| options | `[{label, value, disabled?, tone?: Tone}]` | yes | — | TS per-option `variant` → `tone`. |
| value | DynamicValue (scalar) | no | null | 2W. |
| variant | `segmented process` | no | segmented | |

Commit: on click of a non-active enabled option. Clicking the active option does nothing.
Behaviours to port: segmented: buttons joined (`-ml-px`, only outer corners rounded), active option filled (option tone, else primary), inactive outline (or soft tone), active `z-10`; process: chevron steps 40px high, `clip-path: polygon(0 0, calc(100% - 12px) 0, 100% 50%, calc(100% - 12px) 100%, 0 100%, 12px 50%)`, each step overlaps the previous by 12px, z-index active 10 else `count - index`, `px-10`, active/inactive colours per tone from tokens; disabled options `opacity-50 cursor-not-allowed`.
Bugs not to port: B17 string DSL options `"value/enabled/variant/label"` (JSON objects only); B7 coercion; no selected state for assistive tech (add `role="radiogroup"`/`role="radio"` + `aria-checked`, roving arrows).
AT: click writes; active styling; disabled; process clip-path and z-order; keyboard arrows; readOnly.
Size M.

#### C30 DateTimeInput

Category input (basic). Sources: SP `DateTimeInput` + S17; TS `widgets/date-widget.tsx`, `widgets/datetime-widget.tsx`, `utils.ts parseSmartDate, parseSmartDateTime, parseBoundaryDate, resolveMaxDateBound, resolveMinDateBound, isDateWithinBounds, getDateLocale`; `ui/calendar.tsx` (react-day-picker 10).

| Prop | Type | Req | Default | Description |
|---|---|---|---|---|
| value | DynamicString | yes | — | Basic. 2W. Formats per X7 (date `YYYY-MM-DD`, date-time with offset, time `HH:mm[:ss]`, D17). Empty `""`. |
| enableDate | boolean | no | `!enableTime` | Basic (S17 fallback). |
| enableTime | boolean | no | false | Basic. |
| min | DynamicString | no | — | Basic. ISO date/time/date-time. Date-only bounds = start (min) / end (max) of that local day (TS `parseBoundaryDate`). |
| max | DynamicString | no | — | Basic. |
| label | DynamicString | no | — | Basic. |
| disableFuture | boolean | no | false | Ext. Combines with max, the earlier wins (TS `resolveMaxDateBound`). |
| showTodayButton | boolean | no | true | Ext. Button "Nyní" when time is enabled. |
| showClearButton | boolean | no | true | Ext. |
| todayButtonText, clearButtonText | DynamicString | no | L-`form.today`, `form.clear` | Ext. |
| displayFormat | string (TR35) | no | F5 per locale | Ext. TS `dateFormat` (date-fns tokens). |
| selectAllOnFocus | boolean | no | true | Ext. |

Commit: blur with a changed valid value, Enter, calendar pick, Today, Clear, time change.
Behaviours to port: text input `text-right pr-10` with calendar icon button (Popover trigger) at the right; placeholder = display format lower-cased (TS) localized (cs `d.m.rrrr`, en `dd/mm/yyyy`); input text synced from value only when not focused and the popover is closed; free typing parsed by smart parser: `D.M.YYYY`, `D.M.YY`, `D.M` (current year), optional spaces after dots, optional trailing dot, `DDMMYYYY`, `DDMMYY`, `DDMM`; two-digit year pivot `> 50 → 19xx else 20xx`; `/` and `-` accepted as separators (new for en); date+time `"<date> <H[:mm]>"` and time alone `HH:mm` = today at that time; blur: empty writes `""`, valid in-range writes and reformats, invalid or out-of-range reverts to the last valid value; Enter: valid new manual entry writes and does NOT trigger the Enter behaviour, unchanged value runs the Enter behaviour, out-of-range reverts and stops; calendar popover: selected = parsed text (if valid) else value, `defaultMonth` = same, locale weekday names Monday-first, disabled matchers `{after: maxBound}`, `{before: minBound}`, pick writes and closes (date-only); footer Clear and Today (Today disabled when today is out of bounds); time mode adds a 24h time input (label L-`form.time`) and a Close button, calendar pick keeps the existing time; time-only mode (`enableDate:false, enableTime:true`) shows a time input only.
Bugs not to port: B18 smart parser accepts overflow dates (`31.2.2024` becomes 2 March): validate day/month round-trip; B8 empty value `null` vs `undefined` inconsistency and datetime stored as `Date`; B19 hard-coded `aria-label="Time"`; calendar icon button without accessible name (add L-`form.openCalendar`); TS fallback `new Date(text)` (locale-dependent JS parsing) is dropped.
AT: parser table test (all formats, pivot, overflow rejected, separators); typing + blur writes `YYYY-MM-DD`; datetime writes `YYYY-MM-DDTHH:mm:ss±hh:mm` with the browser offset for that date (D17, test with a fixed `TZ`); time-only writes `HH:mm`; reading `2026-10-16T12:00:00Z` displays local time; out-of-range typed value reverts; Enter after manual entry does not submit, second Enter submits; calendar disabled days and Today disabled out of range; Clear writes ""; min/max from bindings; readOnly cannot open; en locale format.
Size L. Split: T1 date parser and formatter library + tests; T2 date-only widget (input, popover, bounds, Today/Clear, keyboard); T3 date-time and time-only modes.

#### C31 FileUpload

Category input. Sources: TS `widgets/file-widget.tsx` (drop zone, accept aliases, list, download, remove, add link); OB `catalog/files.tsx` FileUpload (dragDepth counter, dedupe, changeAction); D11 upload endpoint.

`FileRef = {id: string, name: string, size: number, type: string, url: string}`.

| Prop | Type | Req | Default | Description |
|---|---|---|---|---|
| value | DataBinding (FileRef[]) | no | [] | 2W. Always an array; `multiple:false` keeps at most one (TS stored a single object, D29). |
| accept | string | no | — | Extensions, MIME types and TS aliases: `excel` (.xls,.xlsx + MIME), `word` (.doc,.docx + MIME), `image` (image/*), `pdf`, `text` (.txt, text/plain), `json`, `markdown` (.md, text/markdown), `zip` (.zip,.7z,.rar + MIME); bare `xyz` → `.xyz`. |
| multiple | boolean | no | false | |
| maxSize | number (bytes) | no | — | Larger files rejected with L-`file.tooLarge(name, size)`. |
| maxFiles | number | no | — | Extra files rejected with L-`file.tooMany(n)`. |
| showDropZone | boolean | no | true | Off → "Add file(s)" link button (TS). |
| dropLabel | DynamicString | no | L-`file.dropFile`/`dropFiles` | TS `innerLabel`. |
| addFileLabel | DynamicString | no | L-`file.addFile`/`addFiles` | |
| uploadUrl | string | no | `/api/uploads` | Upload endpoint (RF8). A relative path is resolved against the agent server (`AgentUrlProvider` base, else the page origin); an absolute URL is used as is. Literal only. |

Commit: after each successful upload batch or removal. Context adds `{value}` (FileRef[]). Replaces TS `form-field-action` `file:change:<name>` and OB `changeAction {count}`.
Upload flow (RF8): selected/dropped files are filtered by accept/maxSize/maxFiles, then each is POSTed; while uploading a row shows name, localized size, progress bar and a cancel button; on success the FileRef is appended (single mode replaces) and written; on failure the row shows L-`file.uploadFailed` with retry and remove; pending files are never written to the data model; the pending count is reported to the Form (submit blocked, §5.4).
Behaviours to port: drop zone `role="button"`, tabIndex 0, Enter/Space opens the picker, drag-over highlight (`border-primary bg-primary/5`) with OB dragDepth counter (no flicker on child elements), dashed border, error border destructive; hidden `<input type=file>` with `accept`/`multiple`, its value reset after change so the same file can be chosen again; list rows: file icon, truncated name, size, download link (`href=url`, `download=name`, `target=_blank`), remove button (hidden when readOnly/disabled); multiple mode dedupes by `name + size` (OB); drop zone and add link hidden when readOnly or disabled.
Bugs not to port: B22 `{file.size && …}` renders "0"; B23 download/remove buttons have only `title` (add aria-labels L-`common.download`/`common.remove` + name); B24 drop accepted when disabled; B25 sizes via `toFixed` ignoring locale (use F7); OB data-URL inlining into the data model.
AT: picker and drop add files (mock RF8); accept alias expansion table; size/count rejection messages; progress and cancel; failure row retry; single mode replaces; remove writes; dedupe; keyboard on drop zone; readOnly hides controls; Form submit blocked while uploading.
Size L. Split: T1 UI + value semantics with a fake upload service; T2 RF8 upload service + progress/abort/error integration.

#### C32 ImageUpload

Category input. Source: OT `ts-form-field.js` `case 'image'` (file upload with `accept="image/*"`, no preview); C31.
Props: C31 props (including `uploadUrl`) except `accept` (fixed `image/*`); `thumbnailSize`: `sm md lg` (48/64/96 px, default md).
Behaviours: as C31, each row shows a thumbnail (`object-fit: cover`, from `url`, from a blob URL while uploading, revoked afterwards); clicking a thumbnail opens a Modal with C09 Preview of the image. Single mode with a value: one surface (`data-slot="image-upload-surface"`), a 160 px `object-contain` preview that opens the Modal, the name and the actions L-`file.changeImage` (the picker; the upload replaces the value) and L-`file.removeImage` (empties it); no drop zone and no row.
AT: thumbnail rendered from url; blob URL revoked after upload; non-image dropped file rejected; preview opens.
Size S.

#### C33 RelationshipPicker

Category input. Source: TS `widgets/relationship-widget.tsx`.

| Prop | Type | Req | Default | Description |
|---|---|---|---|---|
| value | DynamicValue | no | null / [] | 2W. Id (single) or id array (multiple). |
| options | DataBinding \| object[] | yes | — | Records to choose from. |
| mode | `single multiple` | no | single | |
| variant | `dialog dropdown` | no | dialog | |
| targetEntity | DynamicString | no | "" | For L-`form.selectEntity(entity)` placeholder and dialog title. |
| placeholder | DynamicString | no | L-`form.selectEntity` | |
| valueField | string | no | id | Record key stored as value. |
| displayFields | string[] | no | ["name"] | Joined by a space for display; default table columns. |
| chipDisplayFields | string[] | no | displayFields | |
| columns | TableColumn[] (C36) | no | from displayFields (title capitalised, sortable, filterable) | |
| maxChips | number | no | 3 | Then `+N` badge. |
| dialogWidth | string | no | 98vw | TS `modalMaxWidth`. |
| table | object | no | — | Pass-through of C36 flags: `showSearch, showColumnSelector, sortable, filterable, paginated, resizable, reorderable, pageSize, pageSizeOptions, unhideableColumns` (TS defaults of TsTable). |
| searchAction | Action | no | — | Ext. Server search, context adds `{query}`, 300 ms debounce. The agent replaces `options`. |
| loading | DynamicBoolean | no | false | |
| createAction | Action | no | — | Shows the table create button. Context adds `{}`. Replaces TS `picker:create:<targetEntity>`. |
| rowMenu, rowMenuAction | as C36 | no | — | Pass-through. Replaces TS row actions forwarded as `form-field-action`. |

Commit: single: on row click; multiple: on each selection change.
Behaviours to port: trigger div `role="combobox"`, `aria-haspopup` dialog/listbox, Enter/Space opens, `h-9` like Input, chips (secondary Badge, max-w, truncated) with keyboard-removable X, `+N` outline badge, clear-all X, search icon; single mode: table without selection column, row click writes and closes; multiple: selection checkboxes initialised from value (row id = `String(record[valueField])`), selection change writes only when changed (TS loop guard), Done button closes; dialog: header with title L-`form.selectEntity(entity)`, sr-only description L-`form.chooseFromList`, scrollable body; dropdown: popover `w-[90vw] max-w-[800px]`, table area max-h 400px, Done in multiple mode.
Bugs not to port: B26 display text joins `String(undefined)` as "undefined" for missing fields; B27 clear-all X is an svg with onClick (make it a button with aria-label); selected records missing from current `options` (after a server search) show raw ids: keep a client cache of records seen in `options` for chip labels.
AT: single select closes and writes id; multiple selection writes array; chips and +N; chip remove; clear all; display text skips missing fields; search action debounced; chip label persists after options change; dialog vs dropdown; readOnly.
Size L. Split: T1 trigger + chips + dialog single mode; T2 multiple mode, dropdown variant, search and cache.

#### C34 AddressAutocomplete

Category input. Sources: RU `index.html` (debounce 300 ms, min 3 chars, suggestions from `polozky[].nazev/kod`, detail fetch, address formatting), `proxy_server.js` (endpoints, XML→JSON); D8.

`Address = {kod: number, text: string, line1: string, line2: string, line3: string, ulice?: string, cisloDomovni?: string, cisloOrientacni?: string, cisloOrientacniPismeno?: string, cisloEvidencni?: string, castObce?: string, obec: string, psc: string, okres?: string}`.

| Prop | Type | Req | Default | Description |
|---|---|---|---|---|
| value | DataBinding (Address \| null) | no | null | 2W. |
| placeholder | DynamicString | no | L-`ruian.placeholder` | |
| minChars | number | no | 3 | RU. |
| debounceMs | number | no | 300 | RU. |
| showDetail | boolean | no | false | Shows the three formatted lines under the field. |
| ruianUrl | string | no | `/api/ruian` | Base URL of the RÚIAN proxy (RF13). A relative path is resolved against the agent server (`AgentUrlProvider` base, else the page origin); an absolute URL is used as is. Literal only. |

Commit: after a suggestion is chosen and its detail loaded, and on clear.
Behaviours: ARIA combobox input + listbox (`aria-activedescendant`, ArrowUp/Down, Enter selects, Escape closes the list, K2; Escape never clears, D18); fetch `GET <ruianUrl>/suggest?q=` (RF13) after debounce; 404 or empty = L-`ruian.noResults`; selection fetches `<ruianUrl>/address/<kod>` and writes Address; stale responses ignored (request sequence + AbortController); network error message L-`ruian.unavailable`; text input shows `text`; typing after a selection clears `value` to null (an address is only valid when chosen). Formatting per Vyhláška 359/2011 Sb. §6 (ported from RU `displayAddressData`): line1 = street + number (č.ev. always `č.ev. N`, else číslo domovní) + `/číslo orientační` + písmeno; without a street, line1 = část obce + number (§6 odst. 3, e.g. `Dolní Adršpach 13`), or `č.p. N` / `č.ev. N` when the část obce equals the obec; line2 = část obce only when a street is present and the část obce differs from the obec (§6 odst. 4), else empty (in Prague the decree names the katastrální území; VDP has no k.ú. element, so `CastObceNazev` stands in for it); line3 = `PSČ obec` with the PSČ as 5 digits without a space (`16200 Praha 6`; Prague uses `ObvodPrahyNazev` in place of the obec); `text` = the non-empty lines joined by `, `. Verified against Vyhláška 359/2011 Sb. §6 and Příloha č. 1 and recorded VDP fixtures.
Proxy (RF13, backend, architecture §9.4): `GET /api/ruian/suggest?q=` → upstream `https://vdp.cuzk.gov.cz/vdp/ruian/adresnimista/fulltext?adresa=<encoded>` returns `{items: [{kod, text}], more}`; `GET /api/ruian/address/:kod` (digits only, else 400) → upstream `…/vdp/ruian/adresnimista?kodAd=<kod>&mediaType=xml`, parsed with a real XML parser (namespaces stripped), mapped to Address; upstream status passed as 502 with JSON error; `Accept-Encoding: identity` as RU; 5 s timeout; 60 s in-memory cache. Upstream response shapes were verified against live VDP responses recorded for the tests (`packages/agent/test/fixtures/ruian/`, re-checked manually with `apps/server/scripts/record-ruian.ts --check`): fulltext JSON `{polozky: [{kod: number, nazev}], existujiDalsiPolozky}`; the detail XML (default namespace, record at `VdpExportPrvku > PrvkyAdresniMisto > Zaznamy > AdresniMisto`, preceded by a `Podminky > Kod`) supplies the elements read: `Kod`, `TypCislaDomovniho`, `CisloDomovni`, `CisloOrientacni`, `CisloOrientacniPismeno`, `UliceNazev`, `CastObceNazev`, `ObecNazev`, `Psc`, `OkresNazev`, `ObvodPrahyNazev`. There is no `CisloEvidencni` element: a č.ev. is `TypCislaDomovniho` 2 with the number in `CisloDomovni`. Prague records carry no `OkresNazev`. An unknown `kodAd` makes VDP answer 400 with an HTML page, which the proxy reports as 502.
Bugs not to port: B34 `innerHTML` with upstream data (XSS); B35 `kod` not URL-encoded/validated in the proxy; B36 `CisloOrientacniPismeno` ignored; B37 flat regex XML parser keeps the last duplicate tag; B38 direct-call fallback uses `kodAdAc` (different parameter); no stale-response guard; CORS `*`.
AT: debounce and minChars; keyboard listbox; selection writes Address (mocked proxy); stale response discarded; error and empty states; formatting table test (street, no street, č.ev., orientation letter); typing after selection clears value; required check.
Size M (component) + proxy task (RF13, S) + fixture task (S).

### 4.5 Form

#### C35 Form

Category container (D2). Sources: TS `ts-form/index.tsx`, `ts-form-layout.tsx`, `ts-form-field.tsx`, `ts-form-confirmation-dialog.tsx`, `types.ts` (`TsFormProps`, `TsLayout`, `TsRow`, `TsRowItem`, `TsButton`, `TsConfirmation`, `TsErrors`), `utils.ts`. Full semantics in §5.

| Prop | Type | Req | Default | Description |
|---|---|---|---|---|
| rows | FormRow[] | one of rows/tabs | — | `FormRow = {items: FormItem[]}`; `FormItem = {child?: ComponentId, width?: string, align?: "start" \| "center" \| "end"}`. Item without `child` = empty cell (TS `type: "empty"`). |
| tabs | `[{title: DynamicString, rows: FormRow[], visible?: DynamicBoolean}]` | one of rows/tabs | — | Wins over `rows` (TS). |
| footer | `[{child: ComponentId, position?: "start" \| "center" \| "end"}]` | no | [] | Button bar (TS `buttons` + `position`, default end/right). |
| dataPath | string (absolute JSON Pointer, literal) | no | — | Root of the form data for the automatic `data` context and `excludeFromSubmit` (§5.5). |
| errors | DataBinding | no | — | Object `{"<absolute JSON Pointer of a field value>": "message"}` (§5.6). Replaces TS `errors` (nested/dotted `TsErrors`). |
| dirty | DataBinding | no | — | 2W output, written by the client only as `true` on the first user change of any member field (every keystroke, before commit; §5.10). The server writes `false` after save or cancel; the next change writes `true` again. |
| touched | DataBinding | no | — | 2W output, `true` after the first blur of any member field (§5.10). The server resets it with `false`. |
| readOnly | DynamicBoolean | no | false | Propagates to all descendant inputs, hides the footer, disables K1/K2 form behaviours (TS). |
| disabled | DynamicBoolean | no | false | Propagates. |
| activeTab | DynamicNumber | no | 0 | 2W tab index. TS `activeTab` label form dropped. |
| tabChangeAction | Action | no | — | Context adds `{tab}` (index). Replaces TS `onTabChange`. |
| changeAction | Action | no | — | Fired after any descendant field commit. Context adds `{path, value}`. Replaces TS `onFieldChange(name, value, data)`. |
| submitOnEnter | boolean | no | true | K1. |
| validationMode | `touched submit` | no | touched | When client check messages appear (§5.4). |
| fill | boolean | no | false | Form fills the parent height; content scrolls, footer stays pinned (TS `flex h-full min-h-0 flex-col`, content `overflow-y-auto px-1`). |
| maxWidth | number \| string | no | — | Caps the Form's width: a number is px, a string a CSS length copied into max-width (G9). The Form stays start-aligned; without it the Form fills its parent's width. |
| footerDivider | boolean | no | true | Ext. False: the footer has no top border and sits close under the content (`mt-2`). |
| highlightDirtyFooter | boolean | no | false | Ext. While the Form is dirty (the bound `dirty`, else the first user change) the footer carries `data-dirty` and a highlighted look from skin tokens: a primary top border, a primary-tinted opaque surface, `shadow-md`. Clean, the plain divider row. Works with `stickyFooter`. |

Actions: footer Buttons and any descendant Buttons with `formRole` (§5.5). Replaces TS `onAction`, `form-key-action`, `form-field-action`, `form-table-action` events.
Size L. Split: T1 grid rows, tabs layout, hidden-item handling, label-slot alignment, missing child text; T2 field registry, check evaluation, error display, tab error dots, server error map and staleness; T3 footer, submit/cancel/reset roles, `data` context, excludeFromSubmit, busy state, focus first invalid, upload gate; T4 keyboard K1–K4, changeAction, autofocus on tab switch.
AT: see §5.9.

### 4.6 Data

#### C36 Table

Category data (D5). Sources: TS `ts-table/index.tsx` (props and state), `columns.tsx` (`TsTableColumnDef`, `generateColumns`, formatting, `CopyButton`, `copyTextToClipboard`, `parseNumberCellValue`, `parseBooleanCellValue`), `filters.ts`, `ts-table-toolbar.tsx`, `ts-table-view.tsx`, `ts-table-pagination.tsx`, all from `origin/main` e12b952; OB `catalog/data.tsx` DataTable (server paging reference: `page` 1-based, `total`, `loading`, `sortAction`, `pageAction`).

`TableColumn`:

| Key | Type | Default | Description (TS `TsTableColumnDef` key) |
|---|---|---|---|
| key | string | — | Row property. A dotted key (`customer.name`) reads a nested value like TanStack `accessorKey`; `table-query` uses the same accessor. |
| title | DynamicString | — | Header label. |
| type | `text number date datetime boolean badge code avatar progress` | text | Formatting, sorting, filter language. `badge code avatar progress` are Ext. (G8). |
| sortable | boolean | true | |
| filterable | boolean | true | |
| visible | boolean | true | Initial visibility. |
| unshowable | boolean | false | Never visible, dimmed in the selector. |
| width | number \| string | 200 | px number or `"<n>px"` (TS ignored strings, B9). |
| align | `left center right` | left | |
| decimalPlaces | number | 2 | number type. |
| currency | string | — | Ext. number type rendered as currency (F4). |
| toneMap | object `{value: Tone}` | — | Ext. badge type: cell text → Badge tone (G8). |
| defaultTone | Tone | neutral | Ext. badge type: tone of values not in `toneMap` (G8). |
| showSeconds | boolean | true | Ext. datetime type: false shows no seconds (cs `16. 10. 2026 14:30`), in the cell and its title. |
| canBeCopied | boolean | false | Hover copy button. |
| copyOnly | boolean | false | Only a copy button, value hidden. |
| clickable | boolean | false | TS `isClickable` (needs table `clickableColumns`). |
| filterWidget | `combobox` | — | Exact-match combobox filter from faceted values. |
| filterOptions | string[] | — | Ext. Required for `combobox` in server mode (no faceting). |
| cell | ComponentId | — | Ext. Cell template rendered with the row as scope (relative paths). Replaces `renderCell` callback; built-in formatting/copy skipped as in TS. |

Dropped (D13 or wire-incompatible): `excludeFromExport`, per-column `locale` (client locale), `renderCell` function.

| Prop | Type | Req | Default | Description |
|---|---|---|---|---|
| columns | TableColumn[] \| DataBinding | yes | — | |
| rows | DataBinding (object[]) | yes | — | Client: full data set. Server: current page. TS `data` copy into state replaced by live binding (fixes B1 semantics). |
| rowKey | string | no | id | Row id property; index fallback when missing. Replaces `getRowId`. |
| mode | `client server` | no | client | D5. |
| title | DynamicString | no | — | Toolbar heading `text-lg font-semibold`. |
| showSearch | boolean | no | true | TS `showFulltext`. |
| showColumnSelector | boolean | no | true | |
| selectable | boolean | no | true | TS `enableSelection`. |
| selection | DataBinding (row keys[]) | no | — | 2W. Replaces `initialRowSelection` + `onSelectionChange`. |
| sortable, filterable, paginated, resizable, reorderable | boolean | no | true | TS `enable*`. |
| filterRowToggle | boolean | no | false | Ext. A *Column filters* toggle (L-`table.columnFilters`, `aria-pressed`) in the toolbar; needs `filterable`. Hiding the row clears the column filters. |
| showFilterRow | DataBinding (boolean) | no | — | Ext. 2W visibility of the filter row. Absent: shown whenever `filterable` (with the toggle: hidden until toggled); bound to a missing value: hidden. |
| filterRowAction | Action | no | — | Ext. Fired on a toggle after `showFilterRow` is written; context adds `{visible}`. |
| toolbar | ComponentId | no | — | Ext. Drawn in place of the own toolbar row, inside `TableToolbarContext` `{search, controls, selection}`: a C51 Toolbar in it shows the table's search (unless it has its own), appends the controls (Columns, filter row toggle, create) after its `end`, and shows only the selection bar while rows are selected. The title, when set, stays above it. |
| clickableColumns | boolean | no | false | TS `enableClickableColumns`. |
| clickFilterColumns | string[] | no | — | |
| pinnedColumnCount | number | no | 0 | |
| stickyHeader | boolean | no | false | Needs `maxHeight`. |
| maxHeight | number \| string | no | — | |
| unhideableColumns | string[] | no | [] | |
| pageSize | number | no | 10 | |
| pageSizeOptions | number[] | no | [5,10,20,50,100] | A single valid value = fixed page size: no rows-per-page Select, it overrides `pageSize`; server mode writes it to `query.pageSize`, also over an external query with another size (G5). |
| predefinedFilters | object `{key: string}` | no | — | |
| defaultSorting | `[{key, dir: "asc" \| "desc"}]` | no | — | |
| emptyText | DynamicString | no | L-`table.noRecords` | |
| rowAction | Action | no | — | Row click and clickable cell click. Context adds `{rowKey, row, column?}`. Replaces `onRowClick(row, columnKey)`; rows are clickable only when set (TS `enableClickableRows` default true but needed a handler). |
| rowMenu | `[{id: string, label: DynamicString, icon?: IconName, tone?: Tone}]` | no | — | Replaces `singleItemActions` DSL `"action/Label,..."`. |
| rowMenuAction | Action | no | — | Context adds `{actionId, rowKey, row}`. Replaces `onAction`. |
| rowActions | `[{icon: IconName, label: DynamicString, tone?: Tone, action: Action}]` | no | — | Icon buttons in a trailing column pinned right (sticky); `label` = aria-label and `title`; each item's own `action` gets `{key, row}` added to its context (key from `rowKey`), in the row item scope; does not fire rowAction; `[]` adds no column (G7, replaces OB DataTable `rowActions`). |
| bulkMenu | as rowMenu | no | — | Replaces `multipleItemsActions`. |
| bulkAction | Action | no | — | Context adds `{actionId, rowKeys, rows}`. Replaces `onBulkAction`. |
| createAction | Action | no | — | Shows the create button (L-`table.newRecord`, Plus icon). Replaces `showCreateButton` + `onCreateClick`. |
| createLabel | DynamicString | no | L-`table.newRecord` | |
| query | DataBinding | server mode | — | 2W `{page: number (1-based), pageSize, sort: [{key, dir}], filters: {key: string}, search: string}`. |
| rowCount | DynamicNumber | server mode | — | Total rows. |
| loading | DynamicBoolean | no | false | Overlay spinner and `aria-busy`. |
| queryAction | Action | server mode | — | Context adds the whole `query` object. |

Dropped per D13: `showImportButton`, `showExportButton`, `onImport`, `onImportFile`, `importResult`, `onImportResultClose`, `columnsRequiredForImport`, `persistStateKey` and the export menu; `onDataChange` (B1).
Server mode: page/size/sort changes write `query` and fire `queryAction` immediately; column filters after 500 ms (TS debounce), global search after 300 ms; any filter/search change resets `page` to 1; page count = `ceil(rowCount / pageSize)`; sorting and filtering are not applied locally; selection keeps keys across pages; header select-all selects the current page only (TS behaviour); combobox filters use `filterOptions`; `loading` overlays the body (a pending `queryAction` shows only the app's busy overlay). A header click cycles asc → desc → none as in client mode: none writes `sort: []` and fires `queryAction` immediately, a click on another column starts at asc (single-column sort). With `showSearch: false` there is no search input and the query keeps `search: ""`. A fixed page size (single `pageSizeOptions` value) is the query's `pageSize`; an empty query gets it on mount, a query with another size is corrected on mount with one `queryAction`.
Behaviours to port (client mode, all TS):
- Formatting: number via `toLocaleString(locale, {min=max=decimalPlaces})` with the tolerant string parser (`"1 234,5"`, right-most separator is the decimal one, a single `,`/`.` followed by ≤2 digits is decimal); date `Intl.DateTimeFormat(locale)`; datetime 2-digit Y-M-D h:m:s; boolean = read-only Switch (`pointer-events-none`, tabIndex −1) with truthy parsing `true/1/yes/y/on/ano` and falsy `false/0/no/n/off/ne/""`; text `String(value ?? "")`.
- Formatting, Ext. (G8, OB DataTable formats): badge = the Badge primitive (`ui/badge`) with the Badge soft classes (`BADGE_CLASSES[tone].soft`), tone = `toneMap[text]` (own key, valid tones only) else `defaultTone` else neutral; code = `<code>` with `font-mono`; avatar = the C47 Avatar `sm`: a URL (http(s), `blob:`, `data:image/`, `/`, `./`, `../`) → image with the column title as alt (initials/icon fallback on load error), otherwise initials on the chart colour (hidden from AT) plus the visible name; progress = the C48 Progress (fraction 0..1, clamped, tolerant number parsing, tone info) with `aria-label` = column title and a visible locale percent (`42 %` cs, `42%` en) as its text value. Empty cells of these types render nothing.
- Sorting and filtering of the Ext. types: badge, code and avatar filter and search as text; badge and code sort as text; progress sorts and filters as number on the fraction (`0.5..`); avatar is never sortable, whatever `sortable` says (the value may be an image URL, whose order means nothing; sort by a separate text column). `QUERY_COLUMN_TYPES` (schema.ts) maps a column type to the table-query type; a server in server mode maps the column types through it before `applyTableQuery`.
- Sorting: header button cycles asc → desc → none; icon ArrowUp/ArrowDown, ArrowUpDown on header hover; text columns sort with `localeCompare(locale, {sensitivity: "accent"})`; disabled when not sortable.
- Filter row (second header row): debounced input 500 ms, Escape clears immediately; boolean filter Select All/Empty/Yes/No (`all` → "", `!*`, `true`, `false`); combobox filter (faceted unique non-empty values sorted, exact match, click same value clears, X clears).
- Filter language (`filters.ts`): all types `*` not empty, `!*` empty, leading `!` negates; text: case-insensitive substring, wildcards `*` and `?` (anchored full match), `^` start and `$` end anchors, regex fallback to substring; number: exact or string prefix, ranges `10..20`, `..20`, `10..`, non-numeric cell fails; date: `D.M.YYYY`, `D.M.YY` (yr < 50 → 20xx), `YYYY-MM-DD` local, `YYYY`, `M.YYYY`, ranges with `..`, period end semantics (year end, month end, day end), fallback text match on the formatted date; global search: any filterable cell matches with the same tokens.
- Selection: checkbox column 40px; header checkbox selects all rows on the current page, indeterminate when some; selection view filter icon (shown when something is selected) cycles all → selected → unselected with titles; selection written to `selection`.
- Toolbar (order: title, search, Columns, filter row toggle, create): title, column selector dropdown (a labelled *Columns* button) (search input autofocused that keeps focus and swallows keys, Escape clears search first, ordered as displayed, checkbox items, unhideable/unshowable disabled, unshowable dimmed, filter indicator icon on filtered columns, "Clear all filters" item only when a non-predefined filter is active, keeps untouched predefined filters), create button, global search input with search icon (Escape clears).
- Predefined filters: initial column filters; a predefined key becomes "touched" once its value changes; clear-all keeps untouched predefined filters.
- Row menu column (40px, ⋮ ghost button, sr-only L-`table.openMenu`, menu label L-`table.actions`, click does not trigger rowAction); the bulk menu is in the toolbar's selection bar, which replaces the toolbar's content while rows are selected: L-`table.selectedCount(n)`, a labelled *Bulk actions* menu button (`data-slot="table-bulk-menu"`, the items), L-`table.clearSelection`; the actions column exists only with a row menu and its header holds only the sr-only label.
- Row icon actions column (Ext., OB DataTable `rowActions`): last column, sticky right with `border-l`, ghost `icon-sm` buttons in tab order, tone colours (danger = destructive), sr-only header L-`table.rowActions`; a click or Enter on a button does not trigger rowAction; the column is not movable or hideable and never left-pinned.
- Clickable columns: cells styled `text-primary hover:underline`; click on a `clickFilterColumns` cell sets that column filter to the cell value (empty value removes it) instead of rowAction.
- Resizing: TanStack `onChange` mode, 8px handle with hover/active line, double-click resets; min width estimate `max(title.length*8.5 + sort 22 + reorder 36 + padding 24, 60)`.
- Reordering: hover arrows in header (left/right placement by alignment), first/last disabled, leading select/actions columns stay fixed (matched by position, not id).
- Pinned columns: positional freeze of the first N visible data columns plus leading select/actions, `position: sticky` with accumulated rendered widths (fixed columns 40px), opaque `bg-card` backing with tint overlay, `border-r` on the last pinned.
- Sticky header: both header rows sticky; filter row `top` = measured label row height (ResizeObserver); `border-separate border-spacing-0` and per-cell borders (fix #65); `maxHeight` lands on the inner scroll container.
- Copy: hover copy button (`copyOnly` always visible), clipboard API in secure contexts, textarea + `execCommand` fallback, check icon for 1.5 s, aria-label L-`table.copyToClipboard`.
- Pagination: L-`table.rowsSelected(selected, total)` on the left; rows-per-page Select (opens upward); L-`table.pageOf(page, total)`; first/prev/next/last buttons with sr-only labels.
- `paginated:false` = page size 999999 (TS).
Bugs not to port: B1 `onDataChange` never called; B4 hard-coded Czech "Hledat…"/"Žádné hodnoty." in the combobox filter; B9 string widths ignored; B39 "Page 1 of 0" for empty tables (show 1 of 1); B40 selection view mode filters only the current page after pagination (apply before pagination); B41 date filter text fallback hard-coded `cs-CZ`; B42 clipboard default English labels; B43 stale comment about `pinned: "left"`; persisted state (D13).
AT (client): formatting per type and locale; sort cycle and Czech collation (`č` after `c`); every filter token in a table test (port `filters.test.ts` 4 tests and extend); debounce 500 ms; boolean and combobox filters; global search; selection page select-all + indeterminate; selection binding 2W; view-mode cycle; row click context; row menu and bulk menu contexts; clickable column filter; column selector search/visibility/unhideable/unshowable/clear-all keeps predefined; resize double-click reset; reorder arrows; pinned offsets with select column; sticky header top offset; cell template with relative bindings; copy fallback; pagination labels; empty table text; G8 types (`Table.formats.test.tsx`): badge tone from `toneMap` and default for an unknown value, code, avatar initials/image and no sort button, progress bar name/value/percent, badge text sort, progress numeric sort and range filter, axe. (server): query writes and queryAction timing (immediate/300/500 ms), page reset on filter, rowCount page count, loading overlay only from `loading`, selection across pages, no local sort/filter, header sort cycle asc → desc → none (`sort: []`) with one `queryAction` per click, fixed page size (no Select, `query.pageSize`), `showSearch: false` sends `search: ""`.
TanStack v9 port (D25): the TS source uses `@tanstack/react-table` 8; the port targets 9.3.1 and rewrites, not copies, the TanStack calls. Verified against the `migrate-v8-to-v9` skills shipped in `@tanstack/react-table` 9.3.1 and `@tanstack/table-core` 9.3.1 (`skills/migrate-v8-to-v9/`, references `architecture.md`, `state.md`, `feature-apis.md`, `typescript.md`) and the 9.3.1 `.d.ts` files:
- `useReactTable` → `useTable({features, columns, data, ...})` with a module-level `features = tableFeatures({...})`. Register every feature the table uses: `rowSortingFeature`, `columnFilteringFeature` (before `globalFilteringFeature` and `columnFacetingFeature`), `globalFilteringFeature`, `columnFacetingFeature`, `rowPaginationFeature`, `rowSelectionFeature`, `columnVisibilityFeature`, `columnOrderingFeature`, `columnSizingFeature` (before `columnResizingFeature`), `columnResizingFeature`. No `stockFeatures` and no `@tanstack/react-table/legacy` `useLegacyTable` in the final code.
- `getCoreRowModel()` is dropped; `getFilteredRowModel()`, `getSortedRowModel()`, `getPaginationRowModel()`, `getFacetedRowModel()`/`getFacetedUniqueValues()` become the `tableFeatures` slots `filteredRowModel: createFilteredRowModel()`, `sortedRowModel: createSortedRowModel()`, `paginatedRowModel: createPaginatedRowModel()`, `facetedRowModel: createFacetedRowModel()`, `facetedUniqueValues: createFacetedUniqueValues()`. Custom `FilterFn`s (TS `filters.ts`) and built-in `filterFns`/`sortFns` go into feature slots.
- Column defs: `sortingFn` → `sortFn` (`SortingFn` → `SortFn`, `sortingFns` → `sortFns`); `ColumnDef<TData>` → `ColumnDef<typeof features, TData>`, `createColumnHelper<typeof features, TData>()`; rows must be records (stricter `RowData`).
- State: `table.getState()` (TS: `columnOrder`, toolbar visibility, pagination) is removed → `table.state` from the `useTable` selector, `table.Subscribe`/`useSelector`, or `table.store.state`; `onStateChange` is removed, per-slice `state` + `on<Slice>Change` stay.
- Sizing/resizing: `columnSizingInfo`/`onColumnSizingInfoChange` → `columnResizing`/`onColumnResizingChange`; `columnResizeMode: "onChange"`, `getResizeHandler()`, `resetSize()`, `getSize()`, `getIsResizing()` still exist in the 9.3.1 typings.
- Pinning: TsTable freezes columns with its own sticky offsets, not TanStack pinning, so the `left`/`right` → `start`/`end` renames and the `enablePinning` split do not apply unless the port starts using `columnPinningFeature`; if it does, use logical names and `inset-inline-start` CSS.
- Selection: `getIsSomePageRowsSelected()` now means "at least one"; TS already computes indeterminate as `some && !all`, keep that expression.
- Rendering: `flexRender` still works; `table.FlexRender` is the v9 form.
Size L. Split: T1 core render + formatting + rowKey + empty state; T2 sorting + filter language + filter row + global search; T3 pagination + selection + selection view; T4 row click, clickable columns, row/bulk menus, create; T5 column selector, resize, reorder; T6 pinned columns, sticky header, maxHeight; T7 cell templates + copy; T8 server mode (+ RF14 demo scenario).

#### C37 Kanban

Category data. Sources: OB `catalog/kanban.tsx`, `kanbanModel.ts` (+ its tests).

| Prop | Type | Req | Default | Description |
|---|---|---|---|---|
| columns | `[{id: string \| number, label: DynamicString, tone?: Tone}]` \| DataBinding | yes | — | Rendered in order. |
| cards | DataBinding \| object[] | yes | — | `{id, column, title, subtitle?, badge?}` + any keys. Array order within a column. |
| moveAction | Action | no | — | Context adds `{card, from, to, index}`: ids, and `index` = 0-based target position among the shown cards of `to`, counted without the moved card. Drop: position under the pointer. Menu column item and Alt+ArrowLeft/ArrowRight: end of the target column. Menu "Move up/down" and Alt+ArrowUp/ArrowDown: one position within the column (`from` = `to`). Moving is enabled only when set. |
| openAction | Action | no | — | Card click. Context adds `{card}`. |
| emptyText | DynamicString | no | L-`kanban.empty` | |

Behaviours to port: `normalizeColumns` (drop entries without string/number id, label fallback `String(id)`, duplicates first wins, unknown tone dropped), `normalizeCards` (drop without id/column, title fallback, non-string subtitle and non-id badge removed), `groupBoard` (cards of unknown columns neither shown nor counted, per-column count); `createMoveTracker`: a move shows the card in the target column at `index` only until the dispatch promise settles (resolve or reject), newer move of the same card supersedes, moving to the current column and position fires nothing, pending style; HTML5 drag and drop accepted only for drags started on this board, `dropEffect = move`, dragLeave ignores moves into children; the drop slot comes from the pointer and the card midpoints (`insertionIndex`), converted to `index` by removing the dragged card's own position (`dropIndex`); while dragging, the column under the pointer gets a tinted background (`bg-primary/10`, no outline) and a line marks the landing slot (hidden when the drop would not move the card); per-card move button (aria-haspopup menu, aria-label L-`kanban.move(title)`) with a menu of L-`kanban.moveUp` / L-`kanban.moveDown` (when the card is not first / last), a separator, and the other columns (`role="menu"`, first item focused, ArrowUp/Down wrap, Escape closes and refocuses the button, outside mousedown closes); Alt+ArrowLeft/ArrowRight moves to the end of the adjacent column, Alt+ArrowUp/ArrowDown one position within the column (nothing at the edge), and the focused card control keeps focus after a keyboard move; card body is a button when `openAction` is set; column `section aria-label` = label.
Bugs not to port: B44 hard-coded English "Move …", "No cards".
AT: model unit tests ported from OB; render grouping and counts; drop fires moveAction with the pointer `index` and shows the optimistic card at that index until the promise resolves, then snaps to `cards`; drop line position and column tint; reorder within a column by drop, menu and Alt+ArrowUp/ArrowDown; menu keyboard; Alt+Arrow; open click; no move UI without moveAction.
Size M.

#### C38 Calendar

Category data. Sources: OB `catalog/calendar.tsx`, `calendarModel.ts` (+ tests).

| Prop | Type | Req | Default | Description |
|---|---|---|---|---|
| view | `month week day` \| DataBinding | no | month | Ext. 2W when bound (view switcher). Unknown value → month. |
| date | DynamicString | no | — | Ext. `YYYY-MM-DD` anchor of the week and day views. 2W when bound. |
| month | DynamicString | no | current month | `YYYY-MM`. 2W when bound (change vs OB, D29). |
| events | DataBinding \| object[] | no | [] | `{id, date: "YYYY-MM-DD", title, tone?, start?: "HH:MM", end?: "HH:MM"}`. Without `start` the event is all-day (start/end Ext.). |
| navigateAction | Action | no | — | Context adds `{view, month, date, from, to}` (target view, month `YYYY-MM`, anchor and the inclusive shown range `YYYY-MM-DD`; `view`, `date`, `from`, `to` Ext.). Also fired by the view switcher. |
| openAction | Action | no | — | Context adds `{event}` (id). |
| createAction | Action | no | — | Context adds `{date}`; an hour slot of the time grid adds `{date, time: "HH:00"}` (Ext.). |
| maxVisible | number | no | 3 | Events per day before "+N" (month view). |

Behaviours to port: `parseMonth` (`^\d{4}-(0[1-9]|1[0-2])$`, invalid → today's month), `isDateKey` (real calendar dates only), `normalizeEvents` (invalid dropped, duplicates first wins, title fallback, unknown tone dropped), `buildMonth` in UTC, Monday first, `ceil((offset+days)/7)` weeks, outside-month days marked, today from the local date (`aria-current="date"`), `shiftMonth` with year wrap; header prev/next buttons (aria-labels L-`calendar.prev/next`) write `month` when bound and fire `navigateAction`; month title from Intl `month: long, year: numeric` with the first letter upper-cased; weekday short names from Intl; day cell `aria-label` = full date (`dateStyle: full`); day number is a button (aria-label L-`calendar.create(date)`) when `createAction` is set; click on a day's empty area fires create; event chips are buttons with `title`, disabled without `openAction`; "+N" opens a dialog popover with all events (`role="dialog"`, aria-label L-`calendar.allEvents(date)`, first button focused, Escape closes and refocuses, outside mousedown closes).
Bugs not to port: B45 calendar texts hard-coded inside the model (move to the library bundle); B46 `safeLocale` fallback `en-GB` independent of the client locale (use RF5 locale).
Week and day views (Ext., not in OB): anchor = valid `date` in week/day, otherwise `date` if in the shown month, else today if in it, else the 1st (`resolveAnchor`); week = Monday–Sunday around the anchor; header view switcher (`role="group"` aria-label L-`calendar.view`, buttons L-`calendar.viewMonth/viewWeek/viewDay` with `aria-pressed`, ArrowLeft/Right/Home/End move focus) shown when `view` is bound or `navigateAction` is set; prev/next move by one month/week/day (aria-labels L-`calendar.prev/next`, `prevWeek/nextWeek`, `prevDay/nextDay`) and write bound `view`, `month`, `date` before the dispatch; enabled with `navigateAction`, or with bound `month` (month view) / bound `date` (week, day); time grid 00–24 h scrolled to 07:00, one `role="group"` column per day (aria-label = full date, `aria-current="date"`), header button L-`calendar.create(date)` with `createAction`, all-day row (`role="group"`, L-`calendar.allDay`) for events without `start`, timed events as absolutely positioned buttons (default duration 1 h, min. height 30 min, overlapping events share the width in lanes); click on an hour slot fires create with `{date, time}`; month chips of timed events show the start time.
AT: model tests ported; grid for Feb 2026 / Dec→Jan wrap; outside days; today marker; overflow popover keyboard; actions contexts; prev writes bound month; locale cs/en names; week/day ranges, anchor, lanes, switcher writes and keyboard, slot/all-day/header create contexts.
Size M.

#### C39 Chart

Category data. Source: OB `catalog/data.tsx` Chart and helpers `resolveColor`, `niceMax`, `formatY`, `formatYFull`, `smoothPath`, `barPath`, `polar`, `arcPath`, `showXLabel`.

| Prop | Type | Req | Default | Description |
|---|---|---|---|---|
| kind | `line area bar donut` | no | line | |
| series | `[{name?: DynamicString, data: number[], color?: string}]` \| DataBinding | yes | — | Donut uses `series[0]`. |
| labels | string[] \| DataBinding | no | [] | X labels or slice labels. |
| height | number | no | 220 | Values < 100 fall back to 220. |
| showLegend | boolean | no | true when >1 series or donut | |
| showGrid | boolean | no | true | |
| yFormat | `number currency percent` | no | number | Axis compact, tooltip full precision (F2–F4). |
| currency | string | no | CZK | Ext. OB had no currency prop. |
| stacked | boolean | no | false | Bar only. |
| donutLabel | DynamicString | no | — | Centre caption above the total. |

Behaviours to port: pure SVG, width from the container (ResizeObserver, default 600); non-finite data → 0; series name fallback L-`chart.series(n)`; colours `chart-1..6` tokens or CSS colour; y max rounded to 1/2/5×10^k; smooth cubic lines, area fill opacity 0.12; grouped or stacked bars with top-rounded corners; x label thinning ~64 px per label keeping first and last; hover tooltip with guide line; donut: negative values → 0, sweep proportional, centre total; empty data → L-`chart.empty`.
Bugs not to port / gaps fixed: B47 mouse-only tooltips and `aria-label="<kind> chart"` only: add `role="img"` with a localized summary and an sr-only data table; English series fallback.
AT: helper unit tests (niceMax, showXLabel, arcPath); renders paths per kind; stacked sums; donut slices and total; empty state; formatting cs/en; sr-only table content.
Size L. Split: T1 axes + line/area/bar + helpers; T2 donut, legend, tooltip, a11y table.

#### C40 Stat

Category data. Source: OB `content.tsx` Stat, Sparkline.

| Prop | Type | Req | Default | Description |
|---|---|---|---|---|
| label | DynamicString | yes | — | |
| value | DynamicValue (string or number) | yes | — | |
| format | `text number currency percent` | no | number for numbers, text otherwise | Ext. |
| currency | string | no | CZK | Ext. |
| delta | DynamicNumber | no | — | Fraction (0.12 = 12 %). |
| hint | DynamicString | no | — | |
| spark | number[] \| DataBinding | no | — | |

Behaviours to port: delta chip with arrowUp (success) / arrowDown (danger) / remove (muted) and locale percent of |delta|; sparkline only with ≥2 finite values, 100×28 viewBox stretched (`preserveAspectRatio="none"`), `vector-effect: non-scaling-stroke`, area fill, `aria-hidden`; constant series drawn mid-height. Delta chip has sr-only L-`stat.increase/decrease`.
AT: delta directions and formatting; sparkline guard; value formats.
Size S.

#### C41 Stepper

Category data. Source: OB `data.tsx` Stepper.

| Prop | Type | Req | Default | Description |
|---|---|---|---|---|
| steps | `[{title: DynamicString, description?: DynamicString}]` | yes | — | |
| active | DynamicNumber | no | 0 | 0-based; ≥ length = all done. |

Behaviours: states done/active/todo, check icon on done, number otherwise, connector lines hidden at the ends and marked done up to active; `role="list"`, items `role="listitem"`, active `aria-current="step"`; non-finite active → 0; empty steps render nothing.
AT: states for active 0, middle, ≥ length; aria-current.
Size S.

### 4.7 Feedback

#### C42 Toaster

Category feedback. Sources: OB `data.tsx` Toaster (bound items, timers keyed by id, write-back dismiss); TS `ui/sonner.tsx` (rendering primitive).

| Prop | Type | Req | Default | Description |
|---|---|---|---|---|
| items | DataBinding | yes | — | 2W `[{id: string \| number, text: string, title?: string, tone?: Tone}]`. |
| duration | number (ms) | no | 4000 | |
| position | `top-right top-center bottom-right bottom-center` | no | bottom-right | |

Behaviours to port: entries without string/number id ignored; one timer per id surviving re-renders; when the timer fires or the user dismisses, the array without that id is written back; ids removed by the server clear their timers; unmount clears all timers; tone icons info/checkCircle/warning/error; dismiss button aria-label L-`toast.dismiss`; rendered through sonner with ids mapped 1:1 so sonner never owns state; one Toaster per surface (a second one warns and renders nothing).
AT: server push shows toast; auto-dismiss writes array; manual dismiss; server removal; duplicate ids; fake timers.
Size M.

### 4.8 Shell (D7)

Theme and locale stay client-owned (D7). The shell exposes their toggles as built-in controls that act on client stores, never as actions. Next.js coupling (`next/link`, `usePathname`, `next-themes`) is replaced by `activeItem` + actions. The only persisted shell state is the sidebar open/collapsed preference in `localStorage['tswebui-a2ui:sidebar']` (D15); theme and locale are persisted by their client stores.

Composition constraints. These components work in one place only; `Surface` is the parent of the component `root`. No component has `allowedChildren`.

| Component | `allowedParents` | Why |
|---|---|---|
| AppShell (C43) | `["Surface"]` | The client recognises the application frame only by the root of a surface. |
| TopBar (C44) | `["AppShell"]` | Its sidebar trigger and height come from the shell. |
| Sidebar (C45) | `["AppShell"]` | Its open, collapsed and mobile state belongs to the shell. |

#### C43 AppShell

Category shell. Sources: TS `ts-layout/index.tsx` (TsLayout), `ts-sidebar/index.tsx` (`SidebarProvider`, `SidebarInset`).

| Prop | Type | Req | Default | Description |
|---|---|---|---|---|
| content | ComponentId | yes | — | Main area. |
| topBar | ComponentId | no | — | A C44 component. |
| sidebar | ComponentId | no | — | A C45 component. |
| windows | ChildList | no | — | C46 components rendered in a layer over the content area. Window components portal into the window layer wherever they are declared (architecture §7.2). |
| sidebarOpen | DynamicBoolean | no | stored preference, else true desktop / false mobile | 2W. A bound value wins over the stored preference. |
| sidebarCollapsed | DynamicBoolean | no | stored preference, else false | 2W icon rail (desktop only). |
| mobileBreakpoint | number | no | 768 | px. |
| sidebarWidth / collapsedWidth | string | no | 16rem / 4rem | |
| sidePanel | ComponentId | no | — | Right side panel next to `content`, e.g. an agent chat (G10). Without it the two props below are ignored. |
| sidePanelOpen | DynamicBoolean | no | true | 2W. A user close (close button, Escape or backdrop on mobile) writes false. Breakpoint crossings do not change it; not persisted. |
| sidePanelWidth | DynamicString | no | 24rem | 2W CSS length (a number from a binding counts as px). A user resize writes `"<n>px"`. Desktop width clamped to 240–720 px. |

Behaviours to port: mobile = `innerWidth < mobileBreakpoint`, checked on mount and on resize; crossing into mobile closes the sidebar, crossing back restores the last desktop open state; user toggles write the preference to `localStorage['tswebui-a2ui:sidebar']` as `{open, collapsed}` (D15, reads and writes wrapped in try/catch); collapse only on desktop (effective collapsed false on mobile); `isTransitioning` 290 ms during collapse; top bar sticky; content inset with left margin animated to the sidebar width and height `calc(100vh - topBarHeight)` scroll container; sidebar shell context shared with C44/C45. Not exposed: TS `contained` mode (demo only).
Side panel (G10): an `aside` landmark L-`appShell.sidePanel` rendered outside `main`, right of the content inset; when closed it stays mounted with `hidden`, so its content keeps its state. On desktop it is in flow and the content narrows (it is not covered); its height is `calc(100vh - topBarHeight)`, sticky below the top bar. A resize separator L-`appShell.resizePanel` on its left edge (`role="separator"`, vertical, `aria-valuenow/min/max`): dragging previews live and writes the width once on release; ← widens and → narrows by 16 px (Shift 64 px), Home/End set 240/720 px, each key writes at once. A header close button L-`appShell.closePanel`. Below `mobileBreakpoint` the panel is a fixed overlay (at most `100vw` wide) with a blurred backdrop below the top bar, closed by a backdrop click or by Escape through the overlay Escape stack (RF10, D18; a deeper layer takes Escape first); no resize on mobile; Escape on desktop does nothing.
Bugs not to port: B48 two separate keys `sidebar:state` / `sidebar:collapsed` (one namespaced key, D15).
AT: desktop/mobile initial state with mocked width; resize transitions; bound sidebarOpen 2W; collapsed ignored on mobile; preference stored and restored, bound prop wins; windows layer rendering; side panel shown and hidden by sidePanelOpen, close writes it; drag and keyboard resize write sidePanelWidth within the limits; content narrows on desktop; mobile overlay closed by Escape and by the backdrop.
Size M.

#### C44 TopBar

Category shell. Sources: TS `ts-topbar/index.tsx`, `ts-logo/index.tsx`, `mode-toggle/index.tsx`, `locale-toggle/index.tsx`.

| Prop | Type | Req | Default | Description |
|---|---|---|---|---|
| title | DynamicString | no | — | Logo text (TS `Logo.text`). |
| logo | `{imageUrl?: DynamicString, icon?: IconName}` | no | — | Logo graphic: `imageUrl`, else the logo of the client's skin (also without this prop), else `icon`. |
| homeAction | Action | no | — | Logo becomes a button. Replaces `Logo.href`. |
| start, center, end | ChildList | no | — | TS `leftContent`, `centerContent`, `rightContent`. |
| showSidebarTrigger | boolean | no | true | Only when the AppShell has a sidebar. |
| showThemeToggle | boolean | no | false | Built-in dropdown Light/Dark/System on the client theme store. |
| showLocaleToggle | boolean | no | false | Built-in dropdown with CZ/GB flags, "Česky"/"English" (TS). |
| locale | DataBinding | no | — | 2W, `"cs"`/`"en"`. A server write switches the client language (locale store, as the toggle) without `localeChangeAction`; a toggle change writes the new language and then fires `localeChangeAction`. Works without the toggle. Other values ignored (one warning). D7 addendum. |
| height | number | no | 56 | px. |
| bordered | boolean | no | true | |
| showConnectionStatus | boolean | no | true | Connection state indicator (architecture §3.10), L-`connection.*`. Quiet while `connecting` or `online` (a `sr-only` status only); `reconnecting` (warning) and `offline` (destructive) show a pill with the text. |
| centerCollapse | boolean | no | false | Ext. A search center: its children fill a column up to 36rem. Below 768 px the center hides behind a search icon (`top-bar-search-toggle`, L-`topBar.openSearch`) in `end`; the icon or an `a2ui-reveal` from a center child opens the same center node over the bar (`top-bar-search-overlay`) with a close button (L-`topBar.closeSearch`); Escape closes it and returns the focus to the icon. |
| narrowHidden | string[] | no | — | Ext. Ids of slot children hidden below 768 px (for example a company picker the account menu repeats). |
| account | object | no | — | Ext. `{name, login?, detail?, imageUrl?, items?: [{id, label, icon?, action}], company?: {label, options, value, changeAction?}, signOut?: {id, label, action}}`. An avatar button (initials on a chart colour, or the photo; aria-label L-`topBar.account`: name) last in `end` opens a menu: the header (name, login, detail), the items (`data-item-id`), the language and theme as flat radio groups (L-`topBar.language`, L-`topBar.theme`) instead of the standalone toggles, below 768 px the company (written to `value`, then `changeAction`), a separator and `signOut`. |
| themeChangeAction | Action | no | — | Fired after the user changes the theme with the built-in toggle. Context adds nothing; use `getTheme()`. |
| localeChangeAction | Action | no | — | Fired after the user changes the locale with the built-in toggle, so the agent can resend content (D28). Typical context `{"locale": {"@call": "getLocale"}}`. |

Behaviours to port: `header`, sticky top, `z-50`, flex with left (trigger + start), optional centre `flex-1 justify-center`, right `ml-auto`; sidebar trigger (Menu icon) toggles the AppShell sidebar, aria-label L-`sidebar.openMenu/closeMenu`; logo `font-semibold text-lg`, truncated text.
Bugs not to port: B49 ModeToggle labels hard-coded English (use L-`theme.light/dark/system`).
AT: slots render; trigger toggles shell state; account menu order, item dispatch, language and theme in the menu, company only on a narrow window; centerCollapse icon, overlay and Escape; theme toggle changes the client store and fires only `themeChangeAction` when set; locale toggle switches strings in other components and fires `localeChangeAction` with the new locale; bound `locale`: a server write switches the language without `localeChangeAction`, the toggle writes the binding and fires the action, an invalid value changes nothing; connection status states; homeAction.
Size M.

#### C45 Sidebar

Category shell. Source: TS `ts-sidebar/index.tsx` (`Sidebar`, `SidebarHeader`, `SidebarContent`, `SidebarSection`, `SidebarItem`, `SidebarTrigger`, `SidebarFooter`, `SidebarCollapseTrigger`, `findActiveSectionTitle`).

`NavItem = {id: string, label: DynamicString, icon?: IconName, badge?: DynamicString, disabled?: boolean, action?: Action}`; `NavSection = {title: DynamicString, items: NavItem[]}`.

| Prop | Type | Req | Default | Description |
|---|---|---|---|---|
| items | NavSection[] \| NavItem[] \| DataBinding | yes | — | TS `navigation`. |
| activeItem | DynamicString | no | — | 2W id of the active item. Replaces `usePathname` matching (`exact`, prefix). |
| navigateAction | Action | no | — | Context adds `{item}`. An item's own `action` wins (e.g. `functionCall openUrl`). |
| collapsibleSections | boolean | no | false | Accordion mode. |
| logo | `{text?, imageUrl?, icon?}` | no | — | Shown in the sidebar header only without a TopBar (TS). |
| footer | ComponentId | no | — | `SidebarFooter`. |

Behaviours to port: fixed `aside` below the top bar, width animates between `sidebarWidth`/`collapsedWidth`/0 (`transition-all duration-300`), mobile overlay with blurred backdrop below the top bar, click on backdrop or an item closes on mobile, mobile close button (L-`sidebar.closeMenu`); collapse trigger at the edge (L-`sidebar.collapseMenu/expandMenu`); collapsed rail shows icons with tooltips (Radix Tooltip `delayDuration 0`), section titles hidden except during the transition; accordion mode: one open section, the section containing `activeItem` opens on mount and when `activeItem` changes (not on every render, TS pathname effect), header is a title + chevron button (`aria-expanded`, `aria-controls`), collapsed rail shows a chevron-only toggle with the title in a tooltip, content height animated with grid-rows and `motion-safe`, folded items stay mounted; click writes `activeItem` then fires the action; active item `aria-current="page"`; floating trigger when there is no top bar and the sidebar is closed (TS).
Bugs not to port: next/link and pathname coupling; B48 (sidebar preference lives in C43).
AT: flat and sectioned items; active item and aria-current; click writes and fires; accordion single-open and auto-open on activeItem change without overriding a manual toggle on the same item; collapsed tooltips; mobile overlay close; item own action.
Size L. Split: T1 items, active state, navigation, mobile overlay; T2 collapsed rail + tooltips + accordion sections.

#### C46 Window

Category shell. Source: TS `ts-window/index.tsx` (TsWindow, WindowProvider, WindowOutlet).

| Prop | Type | Req | Default | Description |
|---|---|---|---|---|
| child | ComponentId | yes | — | Content. Replaces `openWindow(ReactNode)`. |
| title | DynamicString | no | "" | TS default English "Window" dropped. |
| open | DynamicBoolean | no | true | 2W. Close writes `false`. Replaces `closeWindow(id)`. |
| state | DynamicString `normal minimized maximized` | no | normal | 2W. Replaces ref `minimize/maximize/restore`. |
| x, y, width, height | number | no | 100, 100, 400, 300 | Initial geometry (TS `defaultLeft/Top/Width/Height`). |
| minWidth, minHeight | number | no | 200, 100 | |
| autoFit | boolean | no | true | Fit height to content on mount (TS behaviour). |
| closable | boolean | no | true | |
| modal | boolean | no | false | Backdrop over the window layer, focus trap, `aria-modal="true"`, Escape closes (D18). The way to show agent-opened dialogs (D23). |
| closeAction | Action | no | — | Context adds `{}`. |

Behaviours to port: react-rnd drag by the title bar (`window-drag-handle`), 8-way resize only in normal state, drag stop clamps x to `[0, parentWidth − width]` and y to `[0, parentHeight − 40]`, resize stop clamps edges against the parent with min sizes; minimize to 200×40 keeping a separate minimized position, maximize to the parent size at 0,0 with dragging disabled, restore to the saved rect; title double-click toggles maximize (restores from minimized); center on parent and fit-to-content buttons in normal state (titles L-`window.centerOnScreen/fitToContent`); fit-to-content = content height + paddings + scrollbar + 40 header + 2 border; mount: invisible until measured, then fade in; bring to front on mousedown and on state changes with a z counter per surface; parent ResizeObserver keeps maximized windows filling and normal windows visible; global `user-select: none` during drag/resize, restored after; content `overflow-auto`, hidden when minimized.
Bugs not to port: B10 traffic lights are `div`s without roles or keyboard: use `<button>` with aria-labels L-`window.close/minimize/maximize/restore`; B50 `id` falsy (`0`) makes close a no-op (component id is the key); module-global z-index counter; no close callback (now `open` + `closeAction`). Window gets `role="dialog"`, `aria-modal` = `modal`, `aria-labelledby` the title. Ctrl+F6 cycles windows (architecture §7.3, D31).
AT: drag clamps (mock Rnd callbacks); modal backdrop, focus trap and Escape close; minimize/maximize/restore write `state`; close writes `open=false` and fires closeAction; double-click; z-order on mousedown; fit-to-content height; keyboard on title buttons; parent resize keeps a maximized window filling.
Size L. Split: T1 render, open/state binding, title buttons, z-order, modal; T2 drag/resize clamping, fit/center, parent resize.

---

## 5. Form container semantics (C35)

### 5.1 Membership

Every input component (C19–C34) rendered anywhere inside a Form subtree registers with the nearest Form (RF4): component id, resolved absolute value path (from its `value` DataBinding, after template scope), checks (explicit + implicit from `required`, `min`/`max`), DOM element for focus, the tab index that contains it, and its effective `visible`, `disabled`, `readOnly`. Inputs with a literal `value` register without a path (they cannot receive Form `errors`, and are not in `data`). Nested Forms are not supported (the inner Form warns and behaves as a plain container).

### 5.2 Grid rows (port of TS `ts-form-layout.tsx renderRows`)

1. A row is `display: grid`, `gap-4` (1rem), `items-start`, `grid-template-columns` = the `width` of its visible items joined by spaces (default `1fr`). Any CSS track is allowed (`200px`, `2fr`, `minmax(0,1fr)`, `auto`).
2. Items whose child has effective `visible: false` are removed before the template is computed. A row with no visible items is not rendered.
3. An item without `child` renders an empty cell (TS `empty`). An item whose `child` id is not defined renders L-`form.fieldNotFound(id)` in `text-destructive text-sm` (TS).
4. `align` start/center/end: the cell becomes `flex w-full` with justify-start/center/end and the child `w-fit` (TS alignmentClasses). Without `align` the child is `w-full`.
5. Cells are `min-w-0` so long content truncates instead of widening the row.
6. Label alignment: every cell reserves a `min-h-8` label slot and a `min-h-5` message slot. Field components render their own frame (§2.1). Non-field children (Button, Divider, Alert, Markdown, Text, Card, CheckBox/Switch which label inline) get an empty `min-h-8` top spacer inside Form grids (TS `WIDGETS_WITHOUT_EXTERNAL_LABEL` + placeholder div) so their controls line up with inputs. Divider used as a full-width section heading is placed alone in its row; it gets no spacer when it is the only item (TS row separator behaviour).
7. Rows are separated by `space-y-1`. The content area is `overflow-y-auto px-1` (px-1 keeps focus rings unclipped, TS comment).
8. No responsive collapse in TS, and none in v1 (D30).

### 5.3 Tabs

1. Radix Tabs, trigger list `bg-muted/50`, left aligned, horizontally scrollable with hidden scrollbar.
2. All tab panels are force-mounted and hidden with CSS (TS `forceMount` + `data-[state=inactive]:hidden`) so fields in hidden tabs register, keep drafts and validate.
3. `activeTab` 2W; out-of-range values show tab 0 (TS). A tab with `visible: false` is not shown; if active, the first visible tab is shown without writing.
4. Tab error marker: a tab has errors when any registered field in it (visible, not disabled) currently shows an error message (client check under the current validationMode, or a non-stale server error, or a field `error` prop). Then the trigger gets `aria-invalid="true"`, a red dot `absolute top-1 right-1 h-2 w-2 rounded-full bg-destructive` pulsing under `motion-safe`, an sr-only and `title` text L-`form.tabHasErrors`, and when active the destructive tint (`bg-destructive/15 text-destructive border-destructive/30`).
5. Switching tabs focuses the first `autofocus` field of the new tab (TS "autofocus on mount or tab change").
6. Not ported: B51 TS sets `tabIndex={-1}` on every trigger, which removes tabs from keyboard reach. Here the trigger list is one tab stop with Radix arrow navigation.

### 5.4 Client checks versus server errors

1. Client checks are the spec `@checks` plus the implicit ones (§5.1). They are evaluated reactively on every data change (RF3).
2. Display (validationMode `touched`, default): a field shows its first failing message after its first blur, or after any submit attempt on this Form. Mode `submit`: only after a submit attempt. Before that the field is not marked invalid. This deviates from the reference renderer, which shows errors immediately (S9).
3. Submit gate: a `formRole: "submit"` Button (or K1 Enter) sets `submitAttempted`, then evaluates all registered fields that are visible and not disabled and not readOnly. If any check fails: no action is dispatched, the tab of the first invalid field (tab order, then document order) is activated, that field is focused and scrolled into view, and an `aria-live="polite"` region announces L-`form.hasErrors(n)`. If C31/C32 uploads are pending: no dispatch, message L-`file.uploadPending`.
4. Server errors never block a submit. They arrive through each field's `error` prop or the Form `errors` map and are shown regardless of validationMode.
5. A Button's own spec `@checks` still disable that Button (S9); this is independent of the Form gate.
6. Fixed vs TS: B11 TS Enter "submit" called the button action directly, bypassing `handleSubmit`; TS had no client validation at all (`required/min/max` were ARIA only).

### 5.5 Footer, roles and submit data

1. Footer = three flex groups start/center/end (`flex-1`, centre group centred, end group right aligned), `mt-4 pt-4 border-t`, hidden when the Form is readOnly or when all its buttons are hidden (TS). Buttons inside the footer keep their own variants.
2. `formRole` semantics:
   - `submit`: validation gate (§5.4) → Button confirmation → dispatch. Context gets `data` (5.5.3).
   - `cancel`: no validation, clears touched/submitAttempted, dispatch with `data`. Does not clear the `dirty`/`touched` outputs (§5.10).
   - `reset`: no validation; a Button `confirmation` is shown before reset like for any other role (D37, TS skipped it, treated as a bug), clears touched/submitAttempted and stale-error flags (not the `dirty`/`touched` outputs, §5.10), dispatch with `data`. The client does not restore values itself; the agent answers with `updateDataModel`. TS `type: "reset"` called `form.reset(values)` locally first; that needs a snapshot of server-written values the renderer does not keep. Reset is the agent's job (D29).
   - `none` (default): plain Button, no `data` added (TS `type: "button"`).
3. `data`: when `dataPath` is set and the author context has no `data` key, the client adds `data` = deep copy of the value at `dataPath` with every registered `excludeFromSubmit` field path deleted (property keys first, then array indices from highest to lowest per array, TS `filterExcludeFromSubmit`). Values are sent as JSON; TS `normalizeFormOutput` (null → undefined) is not ported because undefined does not exist on the wire.
4. Busy state: while the dispatch promise of a footer/role button is pending, every footer button is disabled and the clicked one shows a spinner (TS `isSubmitting`, now real).
5. Confirmation: the Button `confirmation` dialog opens after the validation gate; the `data` captured at click time is dispatched when a `confirm` dialog button is clicked (C18).

### 5.6 Server errors and the `errors` map

1. `errors` resolves to an object whose keys are absolute JSON Pointers of field value paths, e.g. `{"/form/email": "E-mail je již použit"}`. A key matching no registered field is ignored (and logged in dev).
2. A field's server error = its `error` prop if non-empty, else `errors[path]`.
3. Staleness (D29): when the user changes a field's value after its server error arrived, the client hides that error locally until the `errors` object or the field's `error` value changes again. TS kept errors until the parent removed them.
4. After a submit-role dispatch settles and the Form now has server errors, the tab of the first errored field is activated and that field takes focus. TS had no equivalent.
5. A field that removes or moves items of its array (C50) re-keys the map with `moveErrors` of the Form registry: the errors at and under an item follow it, those of a removed item are dropped, and the result is written to the bound `errors` path. The focus does not move and stale errors stay hidden.

### 5.7 Keyboard decisions (K)

| Code | Decision |
|---|---|
| K1 | D18. Enter in a single-line text-like control (TextField shortText/obscured/number, NumberField, DateTimeInput text, AddressAutocomplete when its list is closed): if `enterAction` is set, fire it; else `enterBehavior`: `submit` (default inside a Form when `submitOnEnter`) triggers the first visible, enabled `formRole: submit` button of the Form (footer first, then document order) through the full gate §5.4; `next` focuses the next focusable control in the Form (TS `focus:next` selector `input:not([type=hidden]), textarea, select, button`, skipping disabled, `tabIndex -1`, hidden); `none` does nothing. longText: Enter = newline, Ctrl/Cmd+Enter = the same as K1. NumberField and DateTimeInput consume the Enter that only evaluated an expression or committed a new manual value (TS). Enter inside an open popover/listbox selects there and never submits. TS fallback "no submit button → first visible enabled button" is dropped (could trigger Cancel). |
| K2 | D18. Escape: (1) closes the innermost open popover/listbox/menu/dialog (Combobox and MultiSelect clear their search text first); (2) else in a field with `escapeAction` fires it; (3) else when the Form has a visible enabled `formRole: cancel` button, triggers the first one; (4) else bubbles (a Modal or modal Window closes). Escape never clears a field. Replaces TS default "Escape clears the field AND emits cancel" (B10). |
| K3 | readOnly Form: K1 and K2 Form-level behaviours are disabled (TS). |
| K4 | Ctrl/Cmd+S is not handled (no TS precedent). |

### 5.8 Form-level change and tab actions

`changeAction` fires after any registered field's commit (field `changeAction` fires first), context `{path, value}` plus author context. `tabChangeAction` fires after a user tab switch with `{tab}`. Neither fires for programmatic data model updates.

### 5.9 Form acceptance tests

1. Grid template columns from widths; hidden child removed and template recomputed; empty item; missing child text; align classes.
2. Label slot alignment: a Button cell's control top equals the TextField control top (layout test via classes).
3. Tabs: activeTab 2W; force-mounted hidden panels; error dot appears only after blur/submit for client errors and immediately for server errors; aria-invalid on trigger; keyboard reachability.
4. Submit with failing `required` in tab 2 while tab 1 active: no action, tab 2 activated, field focused, live region text.
5. Submit valid: action context contains `data` from dataPath minus excludeFromSubmit paths (including array index case); footer busy until the promise resolves.
6. Server errors map shown under fields; stale after edit; tab switches to first error after response.
7. Enter submits through the gate; Enter after NumberField expression does not; Enter with `enterBehavior: next` moves focus; textarea Ctrl+Enter.
8. Escape: closes popover first; then triggers the Form cancel button when one exists; never clears the field.
9. readOnly hides footer and propagates to inputs; disabled propagates.
10. Pending upload blocks submit.
11. changeAction context; tabChangeAction context.
12. Confirmation on submit uses click-time data.
13. `dirty`: the first keystroke writes `true` once, later keystrokes do not write, a server `false` re-arms it; `touched` turns `true` after a blur (§5.10).

### 5.10 Dirty and touched outputs

1. Source: the per-change `markEdited` of the field registry (RF4). TextField and NumberField report every keystroke, so `dirty` turns `true` before blur or Enter; other fields report on their value change, and every commit also counts.
2. Written once: at the moment of the change the Form reads the bound value from the data model and writes `true` only when it is not already `true`. Later keystrokes write nothing, and neither the data model nor the fields re-render per keystroke because of `dirty`.
3. The reset is the server's: an `updateDataModel` writing `false` (after save, cancel or reset) re-arms the output, and the next change writes `true` again. The client never writes `false`; the cancel and reset roles do not clear it.
4. `touched`: the same rule on the first blur of any member field. It is independent of the per-field touched state that drives the display of client checks (§5.4), which cancel and reset clear.
5. Use (Omnibus D38): bind the `visible` or `disabled` of Save and Cancel and the leave confirmation to `dirty`.

---

## 6. Formatting rules cs / en (F)

Locale is client state (D7, D10): `cs` (default) or `en`. All formatting goes through RF5 with cached Intl formatters.

| Code | Rule |
|---|---|
| F1 | BCP-47 tags: `cs` → `cs-CZ`, `en` → `en-GB` (D16). en-GB is chosen because it keeps day-first dates and 24-hour time, so the TS smart date parser (day-first) works unchanged for both locales. TS used `en-US`, OB `en-GB`. |
| F2 | Numbers: `Intl.NumberFormat`, grouping on: cs `1 234,56` (group U+00A0), en `1,234.56`. Input form (focused NumberField) without grouping: cs `1234,56`, en `1234.56`. Parsing accepts the locale decimal separator; in cs also `.`; group separators only in whole 3-digit groups; a plain space is accepted where the locale groups with U+00A0/U+202F (OB `parseNumberInput`). |
| F3 | Percent: input is a fraction. cs `12 %` (U+00A0 before %), en `12%`. Stat delta and chart axes use 0 fraction digits, tooltips up to 1. |
| F4 | Currency: default currency `CZK`. Every currency in every locale is shown as its ISO 4217 code, never a symbol (D34): `Intl.NumberFormat(tag, {style: "currency", currency, currencyDisplay: "code"})`. cs `1 234,00 CZK`, `4 890,00 EUR` (U+00A0 as group separator and before the code); en `CZK 1,234.00`, `EUR 4,890.00` (U+00A0 after the code). Output verified with Node 22 Intl on 2026-10-16. Applies to NumberField, Table `currency` columns, Stat and the `formatCurrency` function. |
| F5 | Dates (display): cs `16. 10. 2026` (Intl `cs-CZ` numeric), en `16/10/2026`. Date-time: cs `16. 10. 2026 14:30`, en `16/10/2026, 14:30`. 24-hour clock in both. Seconds only in Table `datetime` columns (TS 2-digit Y-M-D h:m:s). Date input display format (C30, editable): cs `d.M.yyyy` (TS default, no spaces), en `dd/MM/yyyy`; placeholders cs `d.m.rrrr`, en `dd/mm/yyyy`. |
| F6 | Date semantics: `YYYY-MM-DD` values are calendar dates, never shifted by timezone (format from parts / UTC). Date-times without offset are local wall time; values with `Z`/offset are converted to the browser timezone for display. No fixed `Europe/Prague` (TS cs locale had it for tables only). Date-time values written by inputs carry the local offset (D17). Week starts Monday in both locales. Month names: cs nominative `říjen 2026` capitalised `Říjen 2026` in Calendar titles (OB `monthTitle`). |
| F7 | File sizes: `Intl.NumberFormat(locale, {style: "unit", unit: "byte" \| "kilobyte" \| "megabyte" \| "gigabyte", maximumFractionDigits: 1})` with 1024 steps: cs `1,5 MB`, en `1.5 MB`. |
| F8 | Booleans in tables: Switch display; filter labels L-`table.yes/no`. |
| F9 | Plurals via `Intl.PluralRules` (cs categories one/few/many/other, en one/other) for library strings with counts (`+N další`, `n řádků`). |
| F10 | Collation: text sorting `localeCompare(locale, {sensitivity: "accent"})` (TS), so `ch` sorts after `h` in cs. |
| F11 | Empty values in display components render `""` (spec type conversion), Table cells empty, Stat value `—`. |
| F12 | `formatDate` TR35 patterns and `formatNumber`/`formatCurrency`/`pluralize` use the same locale; `decimals` absent → locale default (0–2 for numbers, 2 for currency). |

---

## 7. Library strings (L)

Strings live in the client bundle, keys grouped by namespace. Existing TS keys (`locale/cs.ts`, `locale/en.ts` namespaces `table`, `form`, `window`, `sidebar`) are ported verbatim except the import/export keys (D13). New keys:

| Key | cs | en |
|---|---|---|
| form.requiredMessage | Toto pole je povinné | This field is required |
| form.invalidFormat | Neplatný formát | Invalid format |
| form.numberRange(min,max) | Zadejte hodnotu od {min} do {max} | Enter a value from {min} to {max} |
| form.numberMin(min) / numberMax(max) | Minimální hodnota je {min} / Maximální hodnota je {max} | Minimum value is {min} / Maximum value is {max} |
| form.hasErrors(n) | Formulář obsahuje {n} chyb(u/y) (plural) | The form has {n} error(s) |
| form.removeItem(label) | Odebrat {label} | Remove {label} |
| form.openCalendar | Otevřít kalendář | Open calendar |
| form.now | Nyní | Now |
| file.tooLarge(name,size) | Soubor {name} je větší než {size} | File {name} is larger than {size} |
| file.tooMany(n) | Lze nahrát nejvýše {n} souborů | At most {n} files can be uploaded |
| file.uploadFailed | Nahrání selhalo | Upload failed |
| file.retry | Zkusit znovu | Retry |
| file.cancelUpload | Zrušit nahrávání | Cancel upload |
| file.uploadPending | Počkejte na dokončení nahrávání | Wait until the upload finishes |
| common.copy / download / remove / close | Kopírovat / Stáhnout / Odstranit / Zavřít | Copy / Download / Remove / Close |
| modal.dialog | Dialog | Dialog |
| media.unavailable | Médium nelze přehrát | The media cannot be played |
| preview.empty / pdfTitle | Není co zobrazit / Náhled PDF | Nothing to preview / PDF preview |
| kanban.empty / move(t) / moveTo(t) / moveUp / moveDown | Žádné karty / Přesunout {t} / Přesunout {t} do / Posunout nahoru / Posunout dolů | No cards / Move {t} / Move {t} to / Move up / Move down |
| calendar.prev / next / more(n) / create(d) / allEvents(d) | Předchozí měsíc / Další měsíc / +{n} další / Nová událost {d} / Všechny události {d} | Previous month / Next month / +{n} more / New event on {d} / All events on {d} |
| calendar.prevWeek / nextWeek / prevDay / nextDay / view / viewMonth / viewWeek / viewDay / allDay | Předchozí týden / Další týden / Předchozí den / Další den / Zobrazení / Měsíc / Týden / Den / Celý den | Previous week / Next week / Previous day / Next day / View / Month / Week / Day / All day |
| chart.empty / series(n) / summary(kind) | Žádná data / Řada {n} / Graf ({kind}) | No data / Series {n} / {kind} chart |
| stat.increase / decrease | nárůst / pokles | increase / decrease |
| toast.dismiss | Zavřít oznámení | Dismiss notification |
| ruian.placeholder / noResults / unavailable / loading | Začněte psát adresu… / Adresa nenalezena / Adresy teď nejde vyhledat. Pište dál nebo to zkuste za chvíli. / Načítání… | Start typing an address… / No address found / Addresses cannot be searched right now. Keep typing or try again in a moment. / Loading… |
| table.filterSearch / filterNoValues | Hledat… / Žádné hodnoty. | Search… / No values. (fixes B4) |
| theme.light / dark / system / toggle | Světlý / Tmavý / Podle systému / Přepnout motiv | Light / Dark / System / Toggle theme |
| locale.toggle | Jazyk | Language |
| topBar.account / language / theme / openSearch / closeSearch | Účet / Jazyk / Motiv / Hledat / Zavřít hledání | Account / Language / Theme / Search / Close search |
| window.close / minimize / maximize / restore / untitled | Zavřít / Minimalizovat / Maximalizovat / Obnovit / Okno | Close / Minimize / Maximize / Restore / Window |
| connection.connecting / online / reconnecting / offline | Připojování / Připojeno / Obnovování spojení / Odpojeno | Connecting / Online / Reconnecting / Offline |
| avatar.unknown | Neznámá osoba | Unknown person |
| common.confirm / cancel / loading | Potvrdit / Zrušit / Načítání… | Confirm / Cancel / Loading… |
| errors.renderError(component, id) | Chyba komponenty {component} #{id} | {component} #{id} failed |
| form.done | Hotovo | Done |
| appShell.sidePanel / resizePanel / closePanel | Boční panel / Změnit šířku panelu / Zavřít panel | Side panel / Resize panel / Close panel |
| money.currency / currencyFor(label) / invalidAmount | Měna / Měna – {label} / Zadejte platnou částku | Currency / Currency – {label} / Enter a valid amount |

TS file strings (`form.dropFile`, `dropFiles`, `addFile`, `addFiles`, `fileUpload`) move to the `file` namespace, so C31 refers to them as L-`file.*`.

The TS locale type contains functions (`pageOf(page,total)` etc.); the new bundle uses ICU-style templates with named placeholders so it is JSON-serialisable (TS analysis H10). Showcase-only namespaces `nav`, `demo`, and `formEditor` (D6) are not ported.

---

## 8. shadcn primitives deliberately not exposed as components (N)

| Code | Primitive (TS `components/ui/`) | Reason |
|---|---|---|
| N1 | alert-dialog | Used inside Button `confirmation`; a standalone confirm is a Modal. |
| N2 | calendar (react-day-picker) | Internal to C30. The catalog name `Calendar` is the OB month event calendar C38. |
| N3 | command (cmdk) | Internal to C24–C27 and the Table combobox filter. |
| N4 | dialog | Rendered by Modal C16 and RelationshipPicker. |
| N5 | dropdown-menu | Internal to Table menus, column selector, TopBar toggles, Kanban move menu. A generic menu button has no source widget; candidate for later. |
| N6 | form (react-hook-form wrappers) | The A2UI data model replaces RHF state; Form C35 does not use RHF. |
| N7 | input, textarea, label | Internals of C19/C20/C30. |
| N8 | popover | Internal to pickers and RelationshipPicker dropdown. |
| N9 | scroll-area | Internal; List/Form/Sidebar use native overflow. |
| N10 | select | Internal to C25 and Table pagination/boolean filter. |
| N11 | sheet | Unused in TS; Modal (mobile bottom-sheet style) and Window cover it. |
| N12 | sonner | Wrapped by Toaster C42; no direct `toast()` from agents. |
| N13 | table (primitive) | Wrapped by Table C36. |
| N14 | toggle, toggle-group | Unused by the TS library; ButtonGroup C29 covers segmented choice. |
| N15 | tooltip | Exposed as `tooltip` props (Button, Sidebar rail), not as a component. |
| N16 | card, tabs, separator, checkbox, switch, slider, radio-group, badge, alert, accordion, button | Exposed through C13, C14, C17, C22, C23, C21, C28, C07, C08, C15, C18. |

OB components outside D8 and D24 and not in TS are not in the catalog: `DataTable` (superseded by C36), OB `Combobox`/`ChoicePicker` variants beyond the spec (`segmented`, `radio`, `chevron`). TS `TsFormEditor` is out (D6); `ModeToggle`/`LocaleToggle`/`ThemeProvider` are client chrome inside C44.

---

## 9. Source bugs and gaps not to port (B)

| Code | Source | Bug | Fix in catalog |
|---|---|---|---|
| B1 | TS ts-table `onDataChange` | Never called; nested table value immutable | Rows are a live binding; no copy. |
| B2 | TS `widgets/table-widget.tsx` | Dead file | Not ported. |
| B3 | TS form-editor preview | Drops separators/align | D6, editor out. |
| B4 | TS `ts-table-view.tsx` ComboboxColumnFilter | Hard-coded Czech | Library strings. |
| B5 | TS `TsButton.icon` | Declared, not rendered | Button child components. |
| B6 | TS combobox `selectAllOnFocus`; number `min/max/step` | Unused / not enforced | Dropped / implicit checks for `min`/`max`; NumberField has no `step` (D33). |
| B7 | TS select, radio, button-group, multiselect, combobox | `String()` coercion of values | Typed values (D11). |
| B8 | TS date/datetime | `null` vs `undefined` empty; datetime stores `Date` | `""` empty, ISO strings. |
| B9 | TS column `width` | Strings ignored | number or `"<n>px"`. |
| B10 | TS `utils.handleFieldKeyDown`; TsWindow | Escape clears field and emits cancel by default; window controls are `div`s | K2; real buttons. |
| B11 | TS TsForm key handler | Enter submit bypasses validation | §5.4. |
| B12 | TS all widgets | readOnly sets `tabIndex=-1` | Read-only stays focusable. |
| B13 | TS `parseNumericValue` | Only first comma replaced, en grouping breaks | Locale parser. |
| B14 | TS number widget | `aria-valuemin/max` on a textbox | Removed. |
| B15 | TS multiselect/relationship chips | `span role=button` without name | Buttons with aria-label. |
| B16 | TS multiselect/combobox | cmdk value = label, duplicate labels collide | Index keys. |
| B17 | TS button-group | String DSL options | JSON objects. |
| B18 | TS `parseSmartDate` | Overflow dates accepted (31.2. → 2.3.) | Round-trip validation. |
| B19 | TS datetime | `aria-label="Time"` hard-coded | Library string. |
| B20 | TS button/infobox | Whole lucide `icons` map imported | Static IconName map. |
| B21 | TS utils/infobox/button-group | Hard-coded colours | Theme tokens. |
| B22 | TS file widget | `{file.size && …}` renders 0 | Explicit check. |
| B23 | TS file widget | Download/remove only `title` | aria-labels. |
| B24 | TS file widget | Drop accepted when disabled | Guarded. |
| B25 | TS file widget | Sizes ignore locale | F7. |
| B26 | TS relationship | "undefined" in display text | Skip missing fields. |
| B27 | TS relationship | Clear-all is an svg with onClick | Button. |
| B30 | TS markdown copy | No clipboard fallback, no name, hover only | Fallback, label, focus-visible. |
| B31 | OB Preview | Any src scheme | Allowlist. |
| B32 | OB Preview | Hard-coded English | Library strings. |
| B33 | OB Modal | No focus trap | Radix Dialog. |
| B34–B38 | RU | XSS via innerHTML; unencoded `kod`; orientation letter ignored; flat XML parser; `kodAdAc` fallback | See C34. |
| B39 | TS pagination | "Page 1 of 0" | min 1; a table with no rows draws no pagination bar at all. |
| B40 | TS selection view mode | Filters after pagination | Before pagination. |
| B41 | TS date filter fallback | `cs-CZ` hard-coded | Client locale. |
| B42 | TS columns.tsx | English fallbacks ("Select row", "Copy to clipboard") | Library strings. |
| B43 | TS ts-table-view | Stale `pinned: "left"` comment | Not ported. |
| B44 | OB Kanban | English "Move …", "No cards" | Library strings. |
| B45 | OB calendarModel | UI strings in the model | Library strings. |
| B46 | OB Calendar | Locale fallback en-GB | Client locale. |
| B47 | OB Chart | Mouse-only, minimal a11y | sr-only table. |
| B48 | TS sidebar | Two unnamespaced localStorage keys | One key `tswebui-a2ui:sidebar` (D15). |
| B49 | TS ModeToggle | English labels | Library strings. |
| B50 | TS TsWindow | Falsy id breaks close; global z counter | Component id; per-surface counter. |
| B51 | TS form tabs | Triggers `tabIndex=-1` | Radix roving focus. |

---

## 10. Open questions (Q)

All questions Q1–Q21 are answered in [decisions.md](decisions.md): Q1 D19, Q2 D22, Q3 D20, Q4 D17 (offset), Q5 D16, Q6 D23 (Button `child` required), Q7 D23, Q8 D31 (container gap), Q9 D32 (confirmation dialog 1:1 with custom buttons and positions), Q10 D33 (no NumberField stepping or spinner), Q11 D29, Q12 D24, Q13 D31 (Select `clearable` optional, off), Q14 D29, Q15 D29, Q16 D30, Q17 D29, Q18 D29, Q19 D34 (ISO currency codes), Q20 D31 (one live RÚIAN call for fixtures), Q21 D31 (Table defaults stay "everything on").

Answered: Q22 → D35, Q24 (default `buttons` pair) → D36, Q25 (reset shows confirmation) → D37. Former table kept for reference:

| Code | Question | Default |
|---|---|---|
| Q22 | TS declared `action` on each confirmation dialog button but its handler never emitted it (only `confirm` mattered). Should a non-confirm dialog button with `action` dispatch it? | Yes: optional `action`, dispatched with click-time context, then the dialog closes (C18). |
