import { type Action, isDataBinding, type JsonValue } from "@tswebui/protocol/types"
import {
  type FormErrorsBinding,
  type FormFlagBinding,
  FormProvider,
  FormTabProvider,
  useFormApi,
  useFormSnapshot,
  useSurface,
  type WidgetApi,
  type WidgetProps,
} from "@tswebui/renderer/react"
import type { FormDef } from "@tswebui/schemas/components/Form/schema"
import {
  type MouseEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import { flushSync } from "react-dom"
import { LABEL_SLOT_CLASS, MESSAGE_SLOT_CLASS } from "../../field/FieldShell"
import {
  FORM_FOOTER_ATTR,
  FORM_ROLE_ATTR,
  FORM_ROOT_ATTR,
  FORM_SUBMIT_ON_ENTER_ATTR,
} from "../../field/keys"
import { cn } from "../../lib/cn"
import { useChildVisibility } from "../../runtime/childVisibility"
import { useT } from "../../runtime/strings/index"
import { TabsContent, TabsList, TabsTrigger, Tabs as UiTabs } from "../../ui/tabs"
import {
  FormButtonContext,
  type FormButtonContextValue,
  useFormButtonContext,
} from "../Button/formButtonContext"

type Align = "start" | "center" | "end"

type ItemView = {
  readonly child: string | undefined
  readonly width: string | undefined
  readonly align: Align | undefined
}

type RowView = { readonly items: readonly ItemView[] }

type TabView = {
  readonly title: string
  readonly rows: readonly RowView[]
  readonly visible: boolean
}

const ALIGN_CLASS: Record<Align, string> = {
  start: "justify-start",
  center: "justify-center",
  end: "justify-end",
}

/**
 * Components that render `FieldShell` (catalog.md §2.1) and so already own the `min-h-6` label
 * slot and the message slot. Every other child of a grid cell gets both slots as empty
 * spacers, so its control lines up with the inputs next to it (§5.2.6, TS
 * `WIDGETS_WITHOUT_EXTERNAL_LABEL`). CheckBox and Switch label inline but their FieldShell keeps
 * an empty label slot, so a spacer would double it.
 */
const FIELD_FRAME_COMPONENTS: ReadonlySet<string> = new Set([
  "TextField",
  "NumberField",
  "MoneyField",
  "LineItems",
  "Slider",
  "ChoicePicker",
  "Select",
  "MultiSelect",
  "Combobox",
  "RadioGroup",
  "ButtonGroup",
  "DateTimeInput",
  "CheckBox",
  "Switch",
  "FileUpload",
  "ImageUpload",
  "RelationshipPicker",
  "AddressAutocomplete",
])

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value)

const nonEmptyString = (value: unknown): string | undefined =>
  typeof value === "string" && value !== "" ? value : undefined

function toAlign(value: unknown): Align | undefined {
  return value === "start" || value === "center" || value === "end" ? value : undefined
}

/** Converts a resolved value to display text: strings as is, numbers and booleans via String. */
function toDisplayString(value: unknown): string {
  if (typeof value === "string") return value
  if (typeof value === "number" || typeof value === "boolean") return String(value)
  return ""
}

/** The CSS max-width of the Form root (G9): a non-negative number is px, a non-empty string verbatim. */
function toMaxWidth(value: unknown): string | undefined {
  if (typeof value === "number")
    return Number.isFinite(value) && value >= 0 ? `${value}px` : undefined
  if (typeof value === "string") return value.trim() === "" ? undefined : value
  return undefined
}

/** A valid tab index (non-negative integer), else undefined. */
function toIndex(value: unknown): number | undefined {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : undefined
}

/** Tolerant rows (X12): malformed rows and items are skipped, unknown keys ignored. */
function toRows(raw: unknown): RowView[] | undefined {
  if (!Array.isArray(raw)) return undefined
  return raw.flatMap((row) => {
    if (!isRecord(row) || !Array.isArray(row.items)) return []
    const items = row.items.flatMap((item): ItemView[] =>
      isRecord(item)
        ? [
            {
              child: nonEmptyString(item.child),
              width: nonEmptyString(item.width),
              align: toAlign(item.align),
            },
          ]
        : []
    )
    return [{ items }]
  })
}

function toTabs(raw: unknown): TabView[] {
  if (!Array.isArray(raw)) return []
  return raw.map((tab) => {
    const item = isRecord(tab) ? tab : {}
    return {
      title: toDisplayString(item.title),
      rows: toRows(item.rows) ?? [],
      visible: item.visible !== false,
    }
  })
}

/** Reads the `accessibility.label` of ComponentCommon. */
function accessibilityLabel(props: unknown): string | undefined {
  const accessibility = isRecord(props) ? props.accessibility : undefined
  return isRecord(accessibility) ? nonEmptyString(accessibility.label) : undefined
}

/** One grid row (§5.2): hidden children drop their track before the template is built. */
function FormGridRow(props: { row: RowView; api: WidgetApi }): ReactNode {
  const { row, api } = props
  const t = useT()
  const outer = useFormButtonContext()
  const cellContext = useMemo<FormButtonContextValue>(() => ({ ...outer, inCell: true }), [outer])
  const ids = row.items.flatMap((item) => (item.child === undefined ? [] : [item.child]))
  const { byId, isVisible: isChildVisible } = useChildVisibility(ids, api)

  const isVisible = (item: ItemView): boolean =>
    item.child === undefined ? true : isChildVisible(item.child)

  const visible = row.items.filter(isVisible)
  if (visible.length === 0) return null
  const soleDivider =
    visible.length === 1 &&
    visible[0]?.child !== undefined &&
    byId.get(visible[0].child)?.def.component === "Divider"

  return (
    <div
      data-slot="form-row"
      className="grid items-start gap-4"
      style={{ gridTemplateColumns: visible.map((item) => item.width ?? "1fr").join(" ") }}
    >
      {visible.map((item, index) => {
        const id = item.child
        if (id === undefined) {
          return (
            <div key={`empty-${index}`} data-slot="form-cell" data-empty="" className="min-w-0" />
          )
        }
        const entry = byId.get(id)
        if (entry === undefined) {
          return (
            <div key={id} data-slot="form-cell" className="min-w-0 text-destructive text-sm">
              {t("form.fieldNotFound", { field: id })}
            </div>
          )
        }
        const spacer = !FIELD_FRAME_COMPONENTS.has(entry.def.component) && !soleDivider
        const align = item.align
        return (
          <div
            key={id}
            data-slot="form-cell"
            className={cn(
              "min-w-0",
              align && "flex w-full items-start",
              align && ALIGN_CLASS[align]
            )}
          >
            <div className={align ? "w-fit" : "w-full"}>
              <FormButtonContext.Provider value={cellContext}>
                {spacer ? (
                  <div
                    data-slot="form-label-spacer"
                    aria-hidden="true"
                    className={LABEL_SLOT_CLASS}
                  />
                ) : null}
                {api.renderChild(id, { key: id })}
                {spacer ? (
                  <div
                    data-slot="form-message-spacer"
                    aria-hidden="true"
                    className={MESSAGE_SLOT_CLASS}
                  />
                ) : null}
              </FormButtonContext.Provider>
            </div>
          </div>
        )
      })}
    </div>
  )
}

function Rows(props: { rows: readonly RowView[]; api: WidgetApi }): ReactNode {
  return props.rows.map((row, i) => <FormGridRow key={i} row={row} api={props.api} />)
}

const LIST_CLASS =
  "shrink-0 bg-muted/50 w-full max-w-full justify-start overflow-x-auto [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden"

const EMPTY_TABS: ReadonlySet<number> = new Set()

/** Tab error marker classes (§5.3 point 4): destructive tint on the active errored tab (X9). */
const ERROR_TAB_CLASS =
  "data-[state=active]:bg-destructive/15 data-[state=active]:text-destructive data-[state=active]:border-destructive/30"

/**
 * The tab list (§5.3): a tab whose enabled fields show a message gets `aria-invalid`, a red dot
 * and the sr-only and `title` text L-`form.tabHasErrors`. Rendered inside `FormProvider` so it can
 * read the registry, and inside `UiTabs` for the Radix context.
 */
function FormTabBar(props: {
  tabs: readonly TabView[]
  shown: readonly number[]
  onPointerDown: () => void
}): ReactNode {
  const form = useFormApi()
  useFormSnapshot(form)
  const t = useT()
  const errored = form?.tabsWithErrors() ?? EMPTY_TABS
  return (
    <TabsList className={LIST_CLASS} onPointerDown={props.onPointerDown}>
      {props.shown.map((i) => {
        const hasErrors = errored.has(i)
        const hint = hasErrors ? t("form.tabHasErrors") : undefined
        return (
          <TabsTrigger
            key={i}
            value={String(i)}
            className={cn("relative flex-none px-4", hasErrors && ERROR_TAB_CLASS)}
            aria-invalid={hasErrors ? true : undefined}
            title={hint}
            data-has-errors={hasErrors ? "" : undefined}
          >
            {props.tabs[i]?.title}
            {hasErrors ? (
              <>
                <span
                  data-slot="form-tab-error-dot"
                  aria-hidden="true"
                  className="absolute top-1 right-1 h-2 w-2 rounded-full bg-destructive motion-safe:animate-pulse"
                />
                <span className="sr-only">{hint}</span>
              </>
            ) : null}
          </TabsTrigger>
        )
      })}
    </TabsList>
  )
}

/**
 * Side effects of the registry (renders nothing):
 * - §5.6.4: after a submit attempt, the first change of server errors (the `errors` map content
 *   or a field's own `error`; not errors that only moved with their row, `moveErrors`) shows the tab of the first server error and focuses that field.
 *   The Form cannot observe its Buttons' dispatch promise, and the agent's answer to a submit is
 *   new server errors, so the Form reacts to that change. `cancel` and `reset` clear
 *   `submitAttempted`, so errors the agent sends on its own never move the tab or the focus.
 * - §5.6.1: an `errors` key that matches no field value path is ignored and logged once per
 *   errors content (`console.warn`, like the other Form and Button warnings).
 */
function FormEffects(props: { componentId: string }): null {
  const { componentId } = props
  const form = useFormApi()
  const version = useFormSnapshot(form)

  const signature =
    form === null
      ? ""
      : `${form.errorsRevision}\u0001${form
          .fields()
          .flatMap((f) =>
            f.error === undefined || f.error === "" ? [] : [`${f.componentId}\u0002${f.error}`]
          )
          .join("\u0000")}`
  const prevSignature = useRef<string | undefined>(undefined)
  useEffect(() => {
    if (prevSignature.current === signature) return
    prevSignature.current = signature
    if (form === null || !form.submitAttempted) return
    // A microtask: the tab switch is flushed synchronously, which React forbids inside an effect.
    queueMicrotask(() => form.focusFirstServerError())
  }, [signature, form])

  const warned = useRef(new Set<string>())
  // biome-ignore lint/correctness/useExhaustiveDependencies: `version` re-runs the check on every registry change (fields register after the first render)
  useEffect(() => {
    if (form === null) return
    for (const key of form.unmatchedErrorKeys()) {
      const id = `${form.config.errorsKey}\u0000${key}`
      if (warned.current.has(id)) continue
      warned.current.add(id)
      console.warn(
        `[a2ui] Form '${componentId}': errors key '${key}' matches no field value path (catalog.md §5.6.1)`
      )
    }
  }, [form, version, componentId])
  return null
}

/**
 * `leaveGuard` (renders nothing): while the Form is dirty, a
 * `beforeunload` listener makes the browser ask before a reload, a tab close or a typed URL. With
 * `dirty` bound the bound value decides (`boundDirty`, so a server `false` removes the listener);
 * without it the store's local flag does, which turns true on the first edit and never resets.
 * Navigation inside the app is the server's job.
 */
function FormLeaveGuard(props: { enabled: boolean; boundDirty: boolean | undefined }): null {
  const { enabled, boundDirty } = props
  const form = useFormApi()
  // Re-renders when an unbound Form's local dirty flag first turns true.
  useFormSnapshot(form)
  const dirty = boundDirty ?? form?.isDirty() ?? false
  useEffect(() => {
    if (!enabled || !dirty) return
    const onBeforeUnload = (event: BeforeUnloadEvent): void => {
      event.preventDefault()
      // The legacy assignment some browsers still need to show the prompt.
      event.returnValue = ""
    }
    window.addEventListener("beforeunload", onBeforeUnload)
    return () => window.removeEventListener("beforeunload", onBeforeUnload)
  }, [enabled, dirty])
  return null
}

/**
 * `dirtyAction` of a Form without a bound `dirty` (renders nothing): fires once,
 * when the store's local dirty flag first turns true (the first user change, before the field
 * commits). With `dirty` bound the Form fires it from the binding's `true` write instead, once per
 * false→true cycle, so a server `false` re-arms it.
 */
function FormDirtyAction(props: { onDirty: () => void }): null {
  const form = useFormApi()
  const latest = useRef(props)
  latest.current = props
  useFormSnapshot(form)
  const dirty = form?.isDirty() ?? false
  const fired = useRef(false)
  useEffect(() => {
    if (!dirty || fired.current) return
    fired.current = true
    latest.current.onDirty()
  }, [dirty])
  return null
}

/**
 * `changeAction` (§5.8, renders nothing): fires after every committed user change of a field of
 * this Form, with `{path, value}` added to the author context (X5). `useField.commit` dispatches
 * the field's own `changeAction` before it notifies the registry, so the field action goes first.
 * Programmatic data model updates commit nothing, and a readOnly or disabled Form has no commits.
 * A field with a literal value has no pointer, so its context carries only `value`.
 */
function FormChangeAction(props: { action: Action | undefined; api: WidgetApi }): null {
  const form = useFormApi()
  const latest = useRef(props)
  latest.current = props
  useEffect(() => {
    if (form === null) return
    return form.subscribeCommit((event) => {
      const { action, api } = latest.current
      if (action === undefined) return
      const context: Record<string, JsonValue> =
        event.path === undefined ? { value: event.value } : { path: event.path, value: event.value }
      void api.dispatch(action, { context })
    })
  }, [form])
  return null
}

/** A request to focus the first `autofocus` field of `tab`; `seq` makes each request new. */
type AutofocusRequest = { readonly tab: number; readonly seq: number }

/**
 * Autofocus on a tab switch (§5.3 point 5, renders nothing): after the new panel is shown, the
 * first visible, enabled field of the tab whose `autofocus` resolves to true (in DOM order) takes
 * focus. Without such a field the focus stays where it is.
 */
function FormTabAutofocus(props: { request: AutofocusRequest | null; api: WidgetApi }): null {
  const { request, api } = props
  const form = useFormApi()
  const surface = useSurface()
  const apiRef = useRef(api)
  apiRef.current = api
  useEffect(() => {
    if (request === null || form === null || form.config.disabled) return
    // The switch happens on mousedown, whose default action then focuses the trigger, so the
    // field is focused in the next task, after the pointer interaction has placed its focus.
    const timer = setTimeout(() => {
      const candidates = form
        .fields()
        .filter((reg) => reg.tab === request.tab && reg.visible && !reg.disabled)
        .filter((reg) => {
          const autofocus = surface.getEntry(reg.componentId)?.def.autofocus
          return autofocus !== undefined && apiRef.current.resolve<JsonValue>(autofocus) === true
        })
        .flatMap((reg) => (reg.elementRef.current === null ? [] : [reg.elementRef.current]))
        .sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1))
      candidates[0]?.focus()
    }, 0)
    return () => clearTimeout(timer)
  }, [request, form, surface])
  return null
}

type FooterView = { readonly child: string; readonly position: Align }

/** Tolerant footer (X12): items without a child id are skipped, a bad position becomes end. */
function toFooter(raw: unknown): FooterView[] {
  if (!Array.isArray(raw)) return []
  return raw.flatMap((item): FooterView[] => {
    if (!isRecord(item)) return []
    const child = nonEmptyString(item.child)
    return child === undefined ? [] : [{ child, position: toAlign(item.position) ?? "end" }]
  })
}

const FOOTER_GROUPS: readonly Align[] = ["start", "center", "end"]

/** The other footer buttons look blocked while one of them is busy (§5.5.4). */
const FOOTER_BUSY_CLASS =
  "[&[data-busy]_[data-slot=button]:not([aria-busy])]:cursor-not-allowed [&[data-busy]_[data-slot=button]:not([aria-busy])]:opacity-50"

/** The dirty footer (`highlightDirtyFooter`): skin tokens only, the background opaque for sticky. */
const FOOTER_DIRTY_CLASS =
  "border-primary bg-[color-mix(in_oklab,var(--color-primary)_6%,var(--color-surface))] pb-3 shadow-md"

/**
 * Footer (§5.5.1): start, center and end groups (all three always rendered for the layout),
 * children in array order. Hidden children are dropped; with none left there is no footer.
 * While `busy`, a click capture guard swallows clicks on the other footer buttons; the clicked
 * Button already blocks itself and shows its spinner. Enter and Space on a button produce a
 * click, so the guard covers the keyboard too.
 * With `sticky` (`stickyFooter`) the footer sticks to the bottom edge of the nearest scrolling
 * ancestor (the AppShell content, a Window body) on the page background, so Save stays visible on
 * a Form taller than the screen. The footer follows the content div, so `sticky` binds outside it.
 * With `highlightDirty` (`highlightDirtyFooter`) the footer carries `data-dirty` and a
 * highlighted look (a primary top border, a primary-tinted opaque background, a shadow) while the
 * Form is dirty: the bound `dirty` when bound (`boundDirty`), else the store's local flag.
 * Without `divider` (`footerDivider: false`) the footer has no top border and sits
 * close under the content, so a one-field Form (a comment box) keeps its field and button together.
 */
function FormFooter(props: {
  items: readonly FooterView[]
  busy: boolean
  sticky: boolean
  highlightDirty: boolean
  divider: boolean
  boundDirty: boolean | undefined
  api: WidgetApi
}): ReactNode {
  const { items, busy, sticky, highlightDirty, divider, boundDirty, api } = props
  const t = useT()
  const form = useFormApi()
  // Re-renders when an unbound Form's local dirty flag first turns true.
  useFormSnapshot(form)
  const dirty = highlightDirty && (boundDirty ?? form?.isDirty() ?? false)
  const footerRef = useRef<HTMLDivElement>(null)
  const { byId, isVisible } = useChildVisibility(
    items.map((item) => item.child),
    api
  )
  const shown = items.filter((item) => isVisible(item.child))
  if (shown.length === 0) return null

  const guard = (event: MouseEvent<HTMLDivElement>): void => {
    // React events from portaled dialogs bubble through the React tree; only DOM descendants
    // of the footer are guarded.
    if (
      !busy ||
      !(event.target instanceof Node) ||
      footerRef.current?.contains(event.target) !== true
    )
      return
    event.preventDefault()
    event.stopPropagation()
  }

  return (
    <div
      ref={footerRef}
      data-slot="form-footer"
      {...{ [FORM_FOOTER_ATTR]: "" }}
      className={cn(
        "flex shrink-0 items-center gap-2",
        divider ? "border-divider mt-4 border-t pt-4" : "mt-2",
        sticky && "sticky bottom-0 z-10 bg-surface pb-3",
        highlightDirty && "px-3 transition-colors",
        dirty && FOOTER_DIRTY_CLASS,
        FOOTER_BUSY_CLASS
      )}
      {...(sticky ? { "data-sticky": "" } : {})}
      {...(dirty ? { "data-dirty": "" } : {})}
      {...(busy ? { "aria-busy": true, "data-busy": "" } : {})}
      onClickCapture={guard}
    >
      {FOOTER_GROUPS.map((group) => (
        <div
          key={group}
          data-slot={`form-footer-${group}`}
          className={cn("flex flex-1 items-center gap-2", ALIGN_CLASS[group])}
        >
          {shown
            .filter((item) => item.position === group)
            .map((item) =>
              byId.get(item.child) === undefined ? (
                <span key={item.child} className="text-destructive text-sm">
                  {t("form.fieldNotFound", { field: item.child })}
                </span>
              ) : (
                api.renderChild(item.child, { key: item.child })
              )
            )}
        </div>
      ))}
    </div>
  )
}

/**
 * Footer busy state (§5.5.4): true while a footer Button or a role Button of this Form has
 * `aria-busy="true"`. The Form cannot see a Button's dispatch promise, so the Button's
 * `aria-busy` (pending dispatch, or `loading: true`) is the signal.
 */
function useFormBusy(rootRef: RefObject<HTMLDivElement | null>): boolean {
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    const root = rootRef.current
    if (root === null) return
    const selector = `[${FORM_FOOTER_ATTR}] [aria-busy="true"], [${FORM_ROLE_ATTR}][aria-busy="true"]`
    const compute = (): void => {
      const found = Array.from(root.querySelectorAll(selector)).some(
        (el) => el.closest(`[${FORM_ROOT_ATTR}]`) === root
      )
      setBusy(found)
    }
    compute()
    const observer = new MutationObserver(compute)
    observer.observe(root, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["aria-busy"],
    })
    return () => observer.disconnect()
  }, [rootRef])
  return busy
}

type Announcement = { readonly kind: "errors"; readonly n: number } | { readonly kind: "upload" }

/**
 * The Form root element (inside `FormProvider`, so it reads the registry): the content, the
 * footer (not when readOnly) and the polite live region that announces a blocked submit
 * (§5.4.3). Its bubble-phase click handler runs after the role Button's own handler has run
 * the gate, and reads the outcome from the registry. With `submitOnEnter=false` it carries
 * `data-submit-on-enter="false"`, which turns off the default Enter submit of its fields (K1,
 * `field/keys.ts`). With `maxWidth` the root carries an inline `max-width` (G9): it fills a
 * narrower parent and stays start-aligned in a wider one. `stickyFooter` makes the footer sticky,
 * except with `fill`, where it is pinned already.
 */
function FormRoot(props: {
  componentId: string
  fill: boolean
  stickyFooter: boolean
  highlightDirtyFooter: boolean
  footerDivider: boolean
  boundDirty: boolean | undefined
  maxWidth: string | undefined
  label: string | undefined
  readOnly: boolean
  submitOnEnter: boolean
  footer: readonly FooterView[]
  api: WidgetApi
  children: ReactNode
}): ReactNode {
  const {
    componentId,
    fill,
    stickyFooter,
    highlightDirtyFooter,
    footerDivider,
    boundDirty,
    maxWidth,
    label,
    readOnly,
    submitOnEnter,
    footer,
    api,
    children,
  } = props
  const form = useFormApi()
  const t = useT()
  const rootRef = useRef<HTMLDivElement>(null)
  const busy = useFormBusy(rootRef)
  const [announcement, setAnnouncement] = useState<Announcement | null>(null)

  const onClick = (event: MouseEvent<HTMLDivElement>): void => {
    const root = rootRef.current
    if (form === null || root === null || !(event.target instanceof Element)) return
    const button = event.target.closest(`[${FORM_ROLE_ATTR}]`)
    if (button === null || !root.contains(button)) return
    if (button.closest(`[${FORM_ROOT_ATTR}]`) !== root) return
    // A blocked Button ran no gate.
    if (button.getAttribute("aria-disabled") === "true") return
    const role = button.getAttribute(FORM_ROLE_ATTR)
    if (role === "submit") {
      const invalid = form.invalidFields().length
      if (invalid > 0) setAnnouncement({ kind: "errors", n: invalid })
      else if (form.pendingUploads > 0) setAnnouncement({ kind: "upload" })
      else setAnnouncement(null)
    } else if (role === "cancel" || role === "reset") {
      setAnnouncement(null)
    }
  }

  let status = ""
  if (announcement?.kind === "errors") status = t("form.hasErrors", { n: announcement.n })
  else if (announcement?.kind === "upload") status = t("file.uploadPending")

  return (
    <div
      ref={rootRef}
      data-slot="form"
      {...{ [FORM_ROOT_ATTR]: componentId }}
      {...(submitOnEnter ? {} : { [FORM_SUBMIT_ON_ENTER_ATTR]: "false" })}
      {...(fill ? { "data-fill": "" } : {})}
      className={fill ? "flex h-full min-h-0 flex-col" : "flex flex-col"}
      {...(maxWidth === undefined ? {} : { style: { maxWidth } })}
      {...(label === undefined ? {} : { role: "group", "aria-label": label })}
      onClick={onClick}
    >
      {children}
      {readOnly ? null : (
        <FormFooter
          items={footer}
          busy={busy}
          sticky={stickyFooter && !fill}
          highlightDirty={highlightDirtyFooter}
          divider={footerDivider}
          boundDirty={boundDirty}
          api={api}
        />
      )}
      <div
        data-slot="form-status"
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className="sr-only"
      >
        {status}
      </div>
    </div>
  )
}

/**
 * A stable two-way output binding of the Form prop `prop` (`dirty` or `touched`, §5.10); undefined
 * when the prop is not bound. It reads the live data model at event time through the latest `api`
 * and `def`, so the store writes `true` once per false→true cycle; `onRaise` runs right after
 * that write (the `dirtyAction`, synchronously, before any later user event).
 */
function useFlagBinding(
  prop: "dirty" | "touched",
  api: WidgetApi,
  def: Record<string, unknown>,
  onRaise?: () => void
): FormFlagBinding | undefined {
  const apiRef = useRef(api)
  const defRef = useRef(def)
  const raiseRef = useRef(onRaise)
  apiRef.current = api
  defRef.current = def
  raiseRef.current = onRaise
  const bound = api.isBound(prop)
  return useMemo<FormFlagBinding | undefined>(
    () =>
      bound
        ? {
            read: () => {
              const binding = defRef.current[prop]
              return isDataBinding(binding) ? apiRef.current.data(binding["@path"]) : undefined
            },
            write: (value) => {
              apiRef.current.write(prop, value)
              if (value === true) raiseRef.current?.()
            },
          }
        : undefined,
    [bound, prop]
  )
}

/** Stable access to the bound `errors` map (§5.6); undefined when `errors` is not bound. */
function useErrorsBinding(
  api: WidgetApi,
  def: Record<string, unknown>
): FormErrorsBinding | undefined {
  const apiRef = useRef(api)
  const defRef = useRef(def)
  apiRef.current = api
  defRef.current = def
  const bound = api.isBound("errors")
  return useMemo<FormErrorsBinding | undefined>(
    () =>
      bound
        ? {
            read: () => {
              const binding = defRef.current.errors
              return isDataBinding(binding) ? apiRef.current.data(binding["@path"]) : undefined
            },
            write: (value) => apiRef.current.write("errors", value),
          }
        : undefined,
    [bound]
  )
}

/**
 * Form (C35): grid rows or tabs, readOnly/disabled propagated through `FormProvider` (RF4), a
 * footer of Buttons, the announcement of a blocked submit and the footer busy state. The role
 * Buttons own the submit gate, the `data` context and the confirmation (C18, §5.4–§5.5).
 * Keyboard K1–K3 (§5.7, D18) runs in the fields (`field/keys.ts`) against the Form's DOM
 * contract; the Form adds `changeAction` `{path, value}` after a field commit, `tabChangeAction`
 * `{tab}` after a user tab switch and the autofocus of a tab's first `autofocus` field (§5.3.5).
 * The optional `dirty` and `touched` outputs turn `true` on the first user change or blur of a
 * member field; only the server writes them back to `false` (§5.10). `dirtyAction` tells the
 * server each time the Form turns dirty, and `leaveGuard` makes the browser ask before a reload
 * while it is.
 */
export function Form({ props, api, def }: WidgetProps<FormDef>): ReactNode {
  const dirtyBound = api.isBound("dirty")
  const fireDirty = (): void => {
    const action = props.dirtyAction as Action | undefined
    if (action === undefined || props.readOnly === true || props.disabled === true) return
    void api.dispatch(action, { context: {} })
  }
  const dirtyBinding = useFlagBinding("dirty", api, def, fireDirty)
  const touchedBinding = useFlagBinding("touched", api, def)
  const errorsBinding = useErrorsBinding(api, def)
  const tabs = toTabs(props.tabs)
  const rows = toRows(props.rows)
  const tabsMode = tabs.length > 0
  const fill = props.fill === true

  const bound = api.isBound("activeTab")
  const literal = toIndex(props.activeTab)
  // Unbound: local state seeded from the literal; a changed literal re-seeds it.
  const [local, setLocal] = useState<number>(literal ?? 0)
  const [seed, setSeed] = useState<number | undefined>(literal)
  if (!bound && seed !== literal) {
    setSeed(literal)
    setLocal(literal ?? 0)
  }
  // Radix reports one click twice (mousedown, then focus) before the re-render; the ref holds
  // the latest selection so the second report is ignored.
  const lastSelected = useRef<number | undefined>(undefined)

  const activate = (i: number): void => {
    lastSelected.current = i
    setLocal(i)
    if (api.isBound("activeTab")) api.write("activeTab", i)
  }

  // `focusFirstInvalid` (from a role Button's click) shows the tab before it focuses a field in
  // it, so the switch must be committed synchronously: a hidden panel cannot take focus.
  const activateNow = (i: number): void => {
    flushSync(() => activate(i))
  }

  const empty = !tabsMode && (rows === undefined || rows.length === 0)
  const componentId = api.componentId
  useEffect(() => {
    if (empty) console.warn(`Form '${componentId}' has neither rows nor tabs`)
  }, [empty, componentId])

  const raw = bound ? literal : local
  // Out of range or not an integer: show index 0 without writing.
  let active = raw !== undefined && raw < tabs.length ? raw : 0
  const shown = tabs.flatMap((tab, i) => (tab.visible ? [i] : []))
  const first = shown[0]
  // Hidden active tab: show the first visible tab without writing.
  if (first !== undefined && !shown.includes(active)) active = first
  lastSelected.current = active

  // Autofocus on a tab switch runs only for a pointer switch on a trigger. Arrow, Home and End
  // inside the tab list keep focus on the trigger, or roving navigation (§5.3.6) would break;
  // programmatic switches (bound activeTab, blocked submit, server errors) never autofocus,
  // because they either move focus themselves or must not steal it.
  const pointerSwitch = useRef(false)
  const [autofocusRequest, setAutofocusRequest] = useState<AutofocusRequest | null>(null)

  // `select` is the Radix onValueChange handler, so it runs only for user switches (click or
  // keyboard); `tabChangeAction` is dispatched here and never from `activate`.
  const select = (next: string): void => {
    const i = Number(next)
    const pointer = pointerSwitch.current
    pointerSwitch.current = false
    if (!Number.isInteger(i) || i === lastSelected.current) return
    activate(i)
    if (pointer) setAutofocusRequest((prev) => ({ tab: i, seq: (prev?.seq ?? 0) + 1 }))
    const action = props.tabChangeAction as Action | undefined
    if (action !== undefined) void api.dispatch(action, { context: { tab: i } })
  }
  const onTabPointerDown = (): void => {
    pointerSwitch.current = true
  }

  const contentClass = cn("overflow-y-auto px-1", fill && "min-h-0 flex-1")
  let content: ReactNode = null
  if (tabsMode) {
    if (first !== undefined) {
      content = (
        <UiTabs
          value={String(active)}
          onValueChange={select}
          className={cn("w-full min-w-0 gap-0", fill && "min-h-0 flex-1")}
        >
          <FormTabBar tabs={tabs} shown={shown} onPointerDown={onTabPointerDown} />
          {shown.map((i) => (
            // All panels stay mounted so their fields register (§5.3.2); Radix drops its own
            // `hidden` under forceMount, so it is set here.
            <TabsContent
              key={i}
              value={String(i)}
              forceMount
              hidden={i !== active}
              className={cn(
                "min-w-0 space-y-0 overflow-y-auto px-1 pt-2 data-[state=inactive]:hidden",
                fill && "min-h-0 flex-1"
              )}
            >
              <FormTabProvider tab={i}>
                <Rows rows={tabs[i]?.rows ?? []} api={api} />
              </FormTabProvider>
            </TabsContent>
          ))}
        </UiTabs>
      )
    }
  } else if (rows !== undefined && rows.length > 0) {
    content = (
      <div className={contentClass}>
        <div className="space-y-0">
          <Rows rows={rows} api={api} />
        </div>
      </div>
    )
  }

  const label = accessibilityLabel(props)
  const errors = props.errors as JsonValue | undefined
  const dataPath = nonEmptyString(props.dataPath)
  const rootContext = useMemo<FormButtonContextValue>(
    () => ({ dataPath, inCell: false }),
    [dataPath]
  )

  return (
    <FormProvider
      componentId={componentId}
      disabled={props.disabled === true}
      readOnly={props.readOnly === true}
      validationMode={props.validationMode === "submit" ? "submit" : "touched"}
      errors={errors}
      onActivateTab={activateNow}
      dirty={dirtyBinding}
      touched={touchedBinding}
      errorsBinding={errorsBinding}
    >
      <FormEffects componentId={componentId} />
      <FormLeaveGuard
        enabled={props.leaveGuard === true && props.readOnly !== true}
        boundDirty={dirtyBound ? (props.dirty as unknown) === true : undefined}
      />
      {dirtyBound ? null : <FormDirtyAction onDirty={fireDirty} />}
      <FormChangeAction action={props.changeAction as Action | undefined} api={api} />
      <FormTabAutofocus request={autofocusRequest} api={api} />
      <FormButtonContext.Provider value={rootContext}>
        <FormRoot
          componentId={componentId}
          fill={fill}
          stickyFooter={props.stickyFooter === true}
          highlightDirtyFooter={props.highlightDirtyFooter === true}
          footerDivider={props.footerDivider !== false}
          boundDirty={dirtyBound ? (props.dirty as unknown) === true : undefined}
          maxWidth={toMaxWidth(props.maxWidth)}
          label={label}
          readOnly={props.readOnly === true}
          submitOnEnter={props.submitOnEnter !== false}
          footer={toFooter(props.footer)}
          api={api}
        >
          {content}
        </FormRoot>
      </FormButtonContext.Provider>
    </FormProvider>
  )
}
