/**
 * `ShowcaseExample`: a live example. It runs in the page, so its popups, windows and toasts are
 * those of the page. Only an example that is an application frame has a document of its own
 * (`example.html`) as wide as a desktop window: a frame fills its whole document. That document
 * follows the skin by itself (`example.tsx`), so a switch does not restart the example.
 */

import { useLanguage } from "@tswebui/catalog/runtime/locale"
import { useTheme } from "@tswebui/catalog/runtime/theme"
import type { A2UIClient } from "@tswebui/renderer/core/client"
import {
  defineComponent,
  SHELL_ROOT_COMPONENT,
  type WidgetProps,
  WindowLayerOutlet,
  WindowLayerProvider,
} from "@tswebui/renderer/react"
import type { ComponentExample } from "@tswebui/schemas/build/exampleSet"
import { loadExamples } from "@tswebui/schemas/build/examples"
import { componentSchema } from "@tswebui/schemas/schema/common"
import { type ReactNode, useState } from "react"
import { type Static, Type } from "typebox"
import { LiveExample } from "./LiveExample"
import { EXAMPLE_EVENT, type ShownExample, showExample } from "./shownExample"

const ShowcaseExampleProps = Type.Object(
  {
    component: Type.Literal("ShowcaseExample"),
    name: Type.String({ description: "The component whose example is shown." }),
    example: Type.String({ description: "The example's file name without .json." }),
  },
  { description: "A live example of a catalog component." }
)

type ShowcaseExampleDef = Static<typeof ShowcaseExampleProps>

const examples = loadExamples()

interface RootMessage {
  readonly updateComponents?: {
    readonly components?: readonly { id?: string; component?: string }[]
  }
}

/** True for an example whose surface is an application frame. */
export const isFrame = ({ messages }: ComponentExample): boolean =>
  (messages as readonly RootMessage[]).some((message) =>
    message.updateComponents?.components?.some(
      ({ id, component }) => id === "root" && component === SHELL_ROOT_COMPONENT
    )
  )

const showInPage = (client: A2UIClient): (() => void) => showExample({ client, window: null })

/** A ref of the example's frame: its document reports the client it runs on. */
function watchFrame(frame: HTMLIFrameElement | null): (() => void) | undefined {
  if (frame === null) return undefined
  let hide: (() => void) | undefined
  const onExample = (event: Event): void => {
    hide = showExample((event as CustomEvent<ShownExample>).detail)
  }
  frame.addEventListener(EXAMPLE_EVENT, onExample)
  return () => {
    frame.removeEventListener(EXAMPLE_EVENT, onExample)
    hide?.()
  }
}

function ExampleFrame({ example }: { readonly example: ComponentExample }): ReactNode {
  const theme = useTheme()
  const lang = useLanguage()
  const { component, name } = example
  const query = new URLSearchParams({ component, example: name, theme, lang })
  const src = `${import.meta.env.BASE_URL}example.html?${query}`
  return (
    <div className="w-full overflow-x-auto">
      {/* A new key remounts the frame: a changed `src` would add a history entry and break Back. */}
      <iframe
        key={src}
        ref={watchFrame}
        src={src}
        title={`${component}: ${name}`}
        className="h-[640px] w-full min-w-[960px] rounded-md border"
      />
    </div>
  )
}

function ShowcaseExample({ props }: WidgetProps<ShowcaseExampleDef>): ReactNode {
  const lang = useLanguage()
  const [run, setRun] = useState(0)
  const example = examples.find(
    ({ component, name }) => component === props.name && name === props.example
  )
  if (example === undefined) return null
  return (
    <div className="flex flex-col items-end gap-2">
      <button
        type="button"
        className="hover:bg-accent rounded-md border px-3 py-1 text-sm"
        onClick={() => setRun(run + 1)}
      >
        {lang === "cs" ? "Spustit znovu" : "Restart"}
      </button>
      {isFrame(example) ? (
        <ExampleFrame key={run} example={example} />
      ) : (
        <WindowLayerProvider>
          <div data-showcase-example="" className="relative w-full min-w-0">
            <LiveExample key={run} example={example} embedded onClient={showInPage} />
            {/* Windows float over the rest of the page, never over the tabs above the example. */}
            <div className="pointer-events-none absolute inset-x-0 top-0 h-[600px]">
              <WindowLayerOutlet />
            </div>
          </div>
        </WindowLayerProvider>
      )}
    </div>
  )
}

export const schema = componentSchema(ShowcaseExampleProps)

export default defineComponent({
  name: "ShowcaseExample",
  impl: ShowcaseExample,
})
