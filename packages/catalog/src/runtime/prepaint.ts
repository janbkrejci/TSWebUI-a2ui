/**
 * Inline pre-paint script for `index.html` (wired in M11): put it in a
 * `<script>` before the app bundle so the theme and the last skin are applied before first paint.
 *
 * It must resolve the theme exactly like `createThemeStore` in `theme.ts`:
 * stored 'light' / 'dark' win; anything else follows `prefers-color-scheme`.
 * It runs before any module, so it reads `localStorage` directly instead of
 * through `storage.ts`, and only the whitelisted theme and skin keys (D15). ES5 only;
 * every storage and media access is wrapped in try/catch. The skin is stored with its CSS variables
 * (`skin.ts`), which the script only copies; the skin store checks them when it loads.
 */

import { SKIN_STORAGE_KEY } from "./storage.ts"
import { SYSTEM_DARK_QUERY, THEME_STORAGE_KEY } from "./theme.ts"

export const PREPAINT_SCRIPT: string = [
  ";(function () {",
  "  var t = null",
  `  try { t = localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)}) } catch (e) {}`,
  '  if (t !== "light" && t !== "dark") {',
  `    try { t = matchMedia(${JSON.stringify(SYSTEM_DARK_QUERY)}).matches ? "dark" : "light" } catch (e) { t = "light" }`,
  "  }",
  "  var r = document.documentElement",
  '  if (t === "dark") r.classList.add("dark"); else r.classList.remove("dark")',
  "  r.style.colorScheme = t",
  "  try {",
  `    var s = JSON.parse(localStorage.getItem(${JSON.stringify(SKIN_STORAGE_KEY)})).css[t]`,
  "    for (var k in s) r.style.setProperty(k, s[k])",
  "  } catch (e) {}",
  "})()",
].join("\n")
