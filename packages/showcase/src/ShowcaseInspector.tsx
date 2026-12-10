/**
 * `ShowcaseInspector`: a button that opens the protocol inspector, next to the key sequence Ctrl,
 * Shift, Ctrl, Shift. It shows the live example of the page, or the showcase itself on a page
 * without one.
 */
import { useLanguage } from "@tswebui/catalog/runtime/locale"
import { InspectorPanel, useInspectorHotkey } from "@tswebui/react"
import { defineComponent, useOptionalA2UIClient } from "@tswebui/renderer/react"
import { componentSchema } from "@tswebui/schemas/schema/common"
import type { ReactNode } from "react"
import { createPortal } from "react-dom"
import { Type } from "typebox"
import { useShownExample } from "./shownExample"

function ShowcaseInspector(): ReactNode {
  const lang = useLanguage()
  const shown = useShownExample()
  const own = useOptionalA2UIClient()
  const [open, setOpen] = useInspectorHotkey(shown?.window)
  const client = shown?.client ?? own
  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        title="Ctrl, Shift, Ctrl, Shift"
        className="h-control hover:bg-accent rounded-md border px-3 text-sm"
        onClick={() => setOpen(!open)}
      >
        {lang === "cs" ? "Inspektor" : "Inspector"}
      </button>
      {open && client !== null
        ? createPortal(
            <InspectorPanel log={client} onClose={() => setOpen(false)} />,
            document.body
          )
        : null}
    </>
  )
}

export const schema = componentSchema(
  Type.Object(
    { component: Type.Literal("ShowcaseInspector") },
    { description: "Opens the protocol inspector of the shown example." }
  )
)

export default defineComponent({
  name: "ShowcaseInspector",
  impl: ShowcaseInspector,
})
