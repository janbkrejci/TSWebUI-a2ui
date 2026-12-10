/**
 * renderA2UI: DOM test harness on a `LocalSession` (architecture.md §10.2).
 *
 * `await renderA2UI(messages, options)` creates a `LocalSession` that serves `messages` as the
 * initial batch, mounts an `A2UIClient` on it and renders every surface through the real React
 * adapter (`RendererProvider`, `WidgetActionsProvider`, `RenderErrorProvider`, `SurfaceView`).
 * Mounting is async because `client.init()` is async.
 *
 * Lifecycle:
 * - `dispatched` and `errors` are live, append-only arrays: the same instance for the whole
 *   lifetime of the harness, so a destructured reference keeps up with later interactions.
 * - `push(messages)` delivers one server batch through the session's push stream and waits until
 *   it has been applied. Waiting uses a real macrotask, so the harness does not work with
 *   `vi.useFakeTimers()` unless `shouldAdvanceTime` is set.
 * - Mount and `push` run in a tracked act scope (`trackAct`), which the global `afterEach` waits
 *   for, so a timed-out test cannot leave it open into the next test.
 * - `console.error` is spied (calls still print) and recorded in `consoleErrors`.
 * - Cleanup is automatic: `onTestFinished` unmounts the tree, disposes the client, closes the
 *   session, restores `console.error` and resets the theme on `<html>`. `unmount()` does the
 *   same earlier and is idempotent.
 *
 * Test-only module: it imports vitest and Testing Library and must never ship in an app bundle.
 */
import { render } from "@testing-library/react"
import userEvent, { type UserEvent } from "@testing-library/user-event"
import { type BindingMap, defineBindingMap } from "@tswebui/protocol/bindingMap"
import { BASIC_CATALOG_ID } from "@tswebui/protocol/constants"
import type { JsonValue } from "@tswebui/protocol/types"
import { type CatalogJson, createValidator } from "@tswebui/protocol/validate"
import {
  type ComponentType,
  Fragment,
  type ReactNode,
  useCallback,
  useSyncExternalStore,
} from "react"
import { expect, onTestFinished, vi } from "vitest"
import {
  A2UIClient,
  type ClientCatalog,
  type ClientMessageMetadata,
  type MessageValidator,
  type OutgoingAction,
  type OutgoingError,
  type OutgoingMessage,
} from "../../core/client"
import { createBasicFunctionRegistry } from "../../core/functions/basic/index"
import type { FunctionRegistry } from "../../core/functions/registry"
import { type LocalHandler, type LocalReply, LocalSession } from "../../core/transport/local"
import { RenderErrorProvider } from "../ErrorBoundary"
import { createStaticClientState, type RendererConfig, RendererProvider } from "../hooks"
import type { Registry } from "../registry"
import { SurfaceView } from "../SurfaceView"
import { type WidgetActionsConfig, WidgetActionsProvider } from "../widgetApi"
import { trackAct } from "./actTracker"

/** Theme applied to `<html>` (`.dark` class and `color-scheme`). */
export type HarnessTheme = "light" | "dark"

export interface RenderA2UIOptions {
  /** Components to render. */
  readonly registry: Registry
  /** Catalog the messages target (validator + supported catalogId); default: only the basic catalog. */
  readonly catalog?: CatalogJson
  /** Binding map; default `defineBindingMap({})`. */
  readonly bindingMap?: BindingMap
  /** Function registry; default `createBasicFunctionRegistry()`. */
  readonly functions?: FunctionRegistry
  /** BCP 47 locale passed to functions (static client state); default "en". */
  readonly locale?: string
  /** Applied as `.dark` class and `color-scheme` on `<html>`; default "light". */
  readonly theme?: HarnessTheme
  /** Server side of the session: receives every client message, returns the reply batch. */
  readonly handler?: LocalHandler
  /** Clock for action timestamps. */
  readonly now?: () => Date
  /** False leaves the composition constraints out, to render a component outside its place. */
  readonly checkComposition?: boolean
  /** Extra providers around the surfaces. */
  readonly wrapper?: ComponentType<{ children?: ReactNode }>
}

export interface RenderA2UIResult {
  readonly container: HTMLElement
  readonly client: A2UIClient
  readonly session: LocalSession
  /** Live, append-only list of sent `action` messages. */
  readonly dispatched: readonly OutgoingAction[]
  /** Live, append-only list of sent `error` messages. */
  readonly errors: readonly OutgoingError[]
  /** Arguments of every `console.error` call since mount. */
  readonly consoleErrors: readonly (readonly unknown[])[]
  /**
   * Reads an absolute JSON Pointer from a surface's data model; default surface: the first one.
   * Throws when the surface does not exist.
   */
  data(path: string, surfaceId?: string): JsonValue | undefined
  /** `userEvent.setup()` instance. */
  readonly user: UserEvent
  /** Pushes one server batch and waits until it has been applied. */
  push(messages: readonly unknown[]): Promise<void>
  /** Unmounts, disposes the client, closes the session, restores `console.error`. Idempotent. */
  unmount(): void
}

const validators = new WeakMap<CatalogJson, MessageValidator>()
let basicValidator: MessageValidator | undefined

/** Ajv compilation is expensive: one validator per catalog object, one basic-only validator. */
function validatorFor(catalog: CatalogJson | undefined): MessageValidator {
  if (catalog === undefined || catalog.catalogId === BASIC_CATALOG_ID) {
    basicValidator ??= createValidator()
    return basicValidator
  }
  let validator = validators.get(catalog)
  if (validator === undefined) {
    validator = createValidator({ catalogs: [catalog] })
    validators.set(catalog, validator)
  }
  return validator
}

function clientCatalogs(catalog: CatalogJson | undefined): ClientCatalog[] {
  const ids = new Set<string>([BASIC_CATALOG_ID])
  if (catalog !== undefined) ids.add(catalog.catalogId)
  return [...ids].map((catalogId) => ({ catalogId }))
}

/** One macrotask: drains the microtask chains of batch application and report effects. */
const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

/** Every surface of the client, stacked in creation order. */
function SurfacesHost({ client }: { client: A2UIClient }): ReactNode {
  const subscribe = useCallback(
    (listener: () => void) => client.store.subscribe(listener),
    [client]
  )
  const getSnapshot = useCallback(() => client.store.list(), [client])
  const surfaces = useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
  return surfaces.map((surface) => (
    <div data-a2ui-surface={surface.id} key={surface.id}>
      <SurfaceView surface={surface} />
    </div>
  ))
}

let latest: RenderA2UIResult | undefined

/** Mounts `messages` on a `LocalSession` and renders every surface; see the module docs. */
export async function renderA2UI(
  messages: readonly unknown[],
  options: RenderA2UIOptions
): Promise<RenderA2UIResult> {
  const dispatched: OutgoingAction[] = []
  const errors: OutgoingError[] = []
  const handler = options.handler
  const recording = (
    message: OutgoingMessage,
    metadata: ClientMessageMetadata | undefined
  ): LocalReply => {
    if ("action" in message) dispatched.push(message)
    if ("error" in message) errors.push(message)
    return handler === undefined ? [] : handler(message, metadata)
  }
  const session = new LocalSession({ initial: messages, handler: recording })
  const catalogs = clientCatalogs(options.catalog)
  const functions = options.functions ?? createBasicFunctionRegistry()
  const locale = options.locale ?? "en"
  const validator = validatorFor(options.catalog)
  const client = new A2UIClient({
    session,
    validator:
      options.checkComposition === false
        ? { validateServerMessage: validator.validateServerMessage }
        : validator,
    catalogs,
    functions: {
      catalog: (id) =>
        catalogs.some((c) => c.catalogId === id) ? { registry: functions } : undefined,
      getLocale: () => locale,
    },
  })

  const consoleSpy = vi.spyOn(console, "error")

  const theme = options.theme ?? "light"
  const html = document.documentElement
  html.classList.toggle("dark", theme === "dark")
  html.style.colorScheme = theme

  const rendererConfig: RendererConfig = {
    registry: options.registry,
    bindingMap: options.bindingMap ?? defineBindingMap({}),
    functions,
    clientState: createStaticClientState(locale),
  }
  const actionsConfig: WidgetActionsConfig = {
    dispatcher: client,
    agentCalls: client.agentCalls,
    ...(options.now === undefined ? {} : { now: options.now }),
  }
  const report = (message: OutgoingError): void => {
    client.reportError(message)
  }
  const Wrapper = options.wrapper ?? Fragment

  const rendered = render(
    <RendererProvider config={rendererConfig}>
      <WidgetActionsProvider config={actionsConfig}>
        <RenderErrorProvider report={report}>
          <Wrapper>
            <SurfacesHost client={client} />
          </Wrapper>
        </RenderErrorProvider>
      </WidgetActionsProvider>
    </RendererProvider>
  )

  let mounted = true
  const harness: RenderA2UIResult = {
    container: rendered.container,
    client,
    session,
    dispatched,
    errors,
    get consoleErrors() {
      return consoleSpy.mock.calls.map((call) => [...call])
    },
    data(path, surfaceId) {
      const surface = surfaceId === undefined ? client.store.list()[0] : client.store.get(surfaceId)
      if (surface === undefined) {
        throw new Error(`renderA2UI: no surface ${surfaceId === undefined ? "" : `"${surfaceId}"`}`)
      }
      return surface.data.get(path)
    },
    user: userEvent.setup(),
    async push(batch) {
      await trackAct(async () => {
        session.push(batch)
        await flush()
      })
    },
    unmount() {
      if (!mounted) return
      mounted = false
      try {
        rendered.unmount()
      } catch {
        // Already unmounted by Testing Library's cleanup.
      }
      client.dispose()
      session.close()
      consoleSpy.mockRestore()
      html.classList.remove("dark")
      html.style.colorScheme = ""
      if (latest === harness) latest = undefined
    },
  }
  latest = harness
  onTestFinished(() => harness.unmount())

  await trackAct(async () => {
    await client.init()
    await flush()
  })
  return harness
}

function describeChip(chip: Element): string {
  const id = chip.getAttribute("data-a2ui-render-error") ?? chip.getAttribute("data-a2ui-cycle")
  return `${chip.textContent ?? ""} (#${id ?? "?"})`
}

function formatCall(call: readonly unknown[]): string {
  return call
    .map((arg) => (arg instanceof Error ? (arg.stack ?? arg.message) : String(arg)))
    .join(" ")
}

/**
 * Asserts a clean render: no error chip in the document, no `console.error` call and no client
 * error message sent. Without an argument it checks the latest mounted harness.
 */
export function expectNoRenderErrors(harness?: RenderA2UIResult): void {
  const target = harness ?? latest
  if (target === undefined) throw new Error("expectNoRenderErrors: no mounted renderA2UI harness")
  const chips = [...document.body.querySelectorAll(".a2ui-error-chip")].map(describeChip)
  expect(chips, "render error chips in the document").toEqual([])
  const consoleErrors = target.consoleErrors
  expect(
    consoleErrors.length,
    `console.error was called: ${consoleErrors[0] === undefined ? "" : formatCall(consoleErrors[0])}`
  ).toBe(0)
  expect(
    target.errors.map((message) => message.error),
    "client error messages sent"
  ).toEqual([])
}
