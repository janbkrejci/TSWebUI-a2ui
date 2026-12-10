# How to create a skin

A skin is a JSON file with the look of the components: colours, fonts, shape and a logo. It holds no CSS. What it does not set stays as in the default look, so start with a few values.

```json
{
  "id": "ruda",
  "name": { "cs": "Ruda", "en": "Ore" },
  "light": { "primary": "#8a2f0d", "primary-foreground": "#ffffff", "ring": "#c2410c" },
  "dark": { "primary": "#fdba74", "primary-foreground": "#2a1206", "ring": "#fb923c" },
  "fonts": { "sans": ["Georgia", "serif"] },
  "shape": { "radius": 0, "shadow": "none", "controlHeight": 42, "headingWeight": 800 }
}
```

Two complete skins are in `packages/showcase/src/skins/`. Copy one there under a new name and `just showcase` offers it in the top bar.

## Ready skins

The library has two skins, for light and dark mode:

| Skin | Style | Import |
|---|---|---|
| *Tabule* / *Pane* | Windows 11 | `tabule` from `@tswebui/schemas/skins/tabule` |
| *Hliník* / *Aluminium* | macOS | `hlinik` from `@tswebui/schemas/skins/hlinik` |

They use the fonts of the system. On another system the text falls back to that system's font.

## Values

| Key | Value |
|---|---|
| `id` | Lowercase letters, digits and dashes, at most 40. |
| `name` | A text of 1 to 80 characters, or one for each language: `{ "cs": "Ruda", "en": "Ore" }`. |
| `light`, `dark` | Colours by token: the names in `packages/catalog/src/styles/tokens.css` without `--`. A colour is `#rrggbb` or `oklch(L C H)`. Only `border`, `input`, `divider` and `sidebar-border` may be translucent: `oklch(L C H / N%)`. The surfaces are below. |
| `fonts.sans`, `fonts.mono` | 1 to 8 font family names, in order of preference. `-apple-system` is the system font of macOS. |
| `shape.radius` | 0 to 24 px. |
| `shape.controlHeight` | Height of buttons and fields, 28 to 56 px. |
| `shape.spacing` | One step of the spacing scale, 3 to 6 px (default 4): every gap and padding of the components is a multiple of it (`--spacing`). |
| `shape.headingWeight`, `shape.labelWeight` | Font weights in steps of 100: 100 to 800, 100 to 900. |
| `shape.shadow` | `none`, `soft` (the default), `strong`, or `floating`: nearly flat controls, wide shadows under menus and dialogs. |
| `logo` | A base64 data URL of a png, jpeg, webp or svg image, at most 32768 characters. The TopBar shows it unless the agent sends its own `logo.imageUrl`. |

### Surfaces

An app is work on surfaces over a page background, not frames around everything. Each surface token `x` has its text colour `x-foreground`.

| Token | Where |
|---|---|
| `canvas` | The page background behind the work: the AppShell content. A light grey in the default look. |
| `surface` | The work itself: tables, forms, board columns, a Card of variant `surface`. White in the default look; it must differ from `canvas` in both modes. |
| `topbar` | The TopBar. |
| `sidebar` | The Sidebar, with its own `sidebar-*` tokens. |
| `divider` | The line between the surfaces, under the TopBar and above a Form footer; it may be translucent. |
| `card`, `popover` | A bordered card (a card on a board, a separate thing) and menus, popovers and dialogs. |

Muted text (`muted-foreground`) must also be readable on `canvas`, `surface` and `topbar`, and the tones (`primary`, `destructive`, `success`, `warning`, `info`) on `canvas` and `surface`, also on their 10% and 15% tints.

Anything else is refused. Text must have a contrast of at least 4.5 on its background in both modes. A colour you set is checked also against the defaults you keep, so a changed background usually needs its `-foreground` too.

A skin loads no font files. The app imports the fonts it needs (for example a `@fontsource-variable` package); a family that is not installed falls through to the next one.

## Check it

```ts
import { validateSkin } from "@tswebui/schemas/skin/validate"

const result = validateSkin(skin)
if (!result.ok) console.error(result.errors.join("\n"))
// dark: primary-foreground on primary has contrast 2.9, at least 4.5 is needed
```

`SKIN_SCHEMA` in `@tswebui/schemas/skin/schema` is the JSON Schema for editors and other tools. It checks everything but the contrast. The client checks every skin itself: it ignores an invalid one and writes the errors to the console once.

## Use it

An agent writes the skin to the data path `/$skin` of any surface, at any time:

```ts
import { DEFAULT_SKIN, SKIN_POINTER } from "@tswebui/schemas/skin/tokens"

msg.surface("login", { components, dataModel: { $skin: skin } }) // with a new surface
msg.data("login", SKIN_POINTER, skin) // later
msg.data("login", SKIN_POINTER, DEFAULT_SKIN) // back to the default look
```

An app whose agent sends no skin passes it to the component; `null` is the default look:

```tsx
<A2UIApp connection={connection} skin={skin} />
```

The whole page changes at once, with open dialogs and menus, and nothing typed is lost. Light or dark mode stays the user's choice.

To offer skins in a list, show their names with `skinName(skin, lang)` from `@tswebui/schemas/skin/name`.

## No flash after a reload

The browser keeps the last skin. To apply it before the first paint, put `PREPAINT_SCRIPT` from `@tswebui/catalog/runtime/prepaint` into a `<script>` in `index.html`, before the app. `packages/showcase/vite.config.ts` does it with a small Vite plugin.
