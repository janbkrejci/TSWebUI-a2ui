/** The agent of the showcase. It runs in the browser (`inProcessConnection`). */
import { shellApp } from "@tswebui/agent/blueprints/shellApp"
import { toast } from "@tswebui/agent/toasts"
import type { Scenario } from "@tswebui/agent/types"
import { copyTextToClipboard } from "@tswebui/catalog/runtime/clipboard"
import { COPY_ICON_NAME, showcasePages } from "./pages"

const shell = shellApp({
  name: "showcase",
  title: { cs: "Komponenty TSWebUI", en: "TSWebUI components" },
  logo: "layers",
  topBarEnd: () => [
    { id: "tools", component: "Row", gap: "sm", children: ["skinPicker", "inspector"] },
    { id: "skinPicker", component: "ShowcaseSkinPicker" },
    { id: "inspector", component: "ShowcaseInspector" },
  ],
  pages: showcasePages(),
})

export const agent: Scenario = {
  ...shell,
  onAction: async (action, ctx) => {
    if (action.name !== COPY_ICON_NAME) return shell.onAction(action, ctx)
    const name = String(action.context.name)
    if (!(await copyTextToClipboard(name))) return []
    return [
      toast(action.surfaceId, ctx.locale === "cs" ? `Zkopírováno: ${name}` : `Copied: ${name}`),
    ]
  },
}
