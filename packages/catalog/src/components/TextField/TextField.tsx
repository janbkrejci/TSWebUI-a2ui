import { isDataBinding } from "@tswebui/protocol/types"
import type { WidgetProps } from "@tswebui/renderer/react"
import {
  DEFAULT_TEXT_FIELD_ROWS,
  TEXT_FIELD_INPUT_TYPES,
  TEXT_FIELD_VARIANTS,
  type TextFieldInputType,
  type TextFieldVariant,
} from "@tswebui/schemas/components/TextField/constants"
import type { TextFieldDef } from "@tswebui/schemas/components/TextField/schema"
import {
  type ChangeEvent,
  type FocusEvent,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import { FieldShell } from "../../field/FieldShell"
import { useFieldKeys } from "../../field/keys"
import { useField } from "../../field/useField"
import { cn } from "../../lib/cn"
import { renderIcon } from "../../runtime/icons"
import { useT } from "../../runtime/strings"
import { Button as UiButton } from "../../ui/button"
import { Input } from "../../ui/input"
import { Textarea } from "../../ui/textarea"
import {
  ariaKeyShortcuts,
  isMacPlatform,
  isObscured,
  matchesShortcut,
  parseShortcut,
  shortcutLabel,
} from "../Button/shortcut"
import { buttonClasses } from "../Button/variants"

type TextControl = HTMLInputElement | HTMLTextAreaElement

/** Read-only look (TS `getFieldClasses`); no `select-none`, so the value can still be copied. */
const READ_ONLY_CLASSES = "focus-visible:ring-0 shadow-none cursor-default"

const warned = new Set<string>()

function warnOnce(key: string, message: string): void {
  if (warned.has(key)) return
  warned.add(key)
  console.warn(message)
}

function toText(value: unknown): string {
  if (typeof value === "string") return value
  if (typeof value === "number" || typeof value === "boolean") return String(value)
  return ""
}

function isVariant(value: unknown): value is TextFieldVariant {
  return typeof value === "string" && (TEXT_FIELD_VARIANTS as readonly string[]).includes(value)
}

function isInputType(value: unknown): value is TextFieldInputType {
  return typeof value === "string" && (TEXT_FIELD_INPUT_TYPES as readonly string[]).includes(value)
}

function normalizeRows(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 1
    ? Math.floor(value)
    : DEFAULT_TEXT_FIELD_ROWS
}

function normalizeMaxLength(value: unknown): number | undefined {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : undefined
}

/**
 * TextField (C19): a single-line, multi-line, number-as-text or password input. A port of TSWebUI
 * `widgets/text-widget.tsx` and `widgets/textarea-widget.tsx`.
 *
 * Every keystroke is written to the bound value (S13). A local draft mirrors the value: an
 * external change replaces it only while the field is not focused (X6), or once the field itself
 * sent a K1 Enter (a Form submit) and nothing was typed since, so a server can clear a focused
 * comment box after Ctrl/Cmd+Enter sent it. `changeAction` fires on
 * blur or a K1 Enter when the text differs from the text at focus. Enter and Escape follow K1/K2
 * (`useFieldKeys`): Escape never clears the field, Enter submits through the Form's submit
 * button, which runs the checks (D18). A `shortcut` (single-line variants) focuses the field and
 * selects its text from anywhere unless a modal lies above it; a field that is not laid out (in a
 * collapsed TopBar center) first sends `a2ui-reveal` up the tree and is focused a frame later.
 * With `plain` the field shows its label and its value as body text
 * (`data-slot="text-field-plain"`), stays a Form member and is read-only; an empty value shows the
 * placeholder, else an em dash, muted. With `valueAction` a non-empty plain value is a link-styled
 * button that fires it with `{value}`.
 */
export function TextField({ props, def, api }: WidgetProps<TextFieldDef>): ReactNode {
  const t = useT()
  const where = `${api.surfaceId}/${api.componentId}`

  const rawVariant: unknown = props.variant
  const variant: TextFieldVariant = isVariant(rawVariant) ? rawVariant : "shortText"
  const rawInputType: unknown = props.inputType
  const inputType: TextFieldInputType = isInputType(rawInputType) ? rawInputType : "text"
  useEffect(() => {
    if (rawVariant !== undefined && !isVariant(rawVariant)) {
      warnOnce(
        `${where}/variant`,
        `[a2ui] TextField #${where}: unknown variant "${String(rawVariant)}", using shortText`
      )
    }
    if (rawInputType !== undefined && !isInputType(rawInputType)) {
      warnOnce(
        `${where}/inputType`,
        `[a2ui] TextField #${where}: unknown inputType "${String(rawInputType)}", using text`
      )
    }
  }, [rawVariant, rawInputType, where])

  const multiline = variant === "longText"
  const rows = normalizeRows(props.rows)
  const maxLength = normalizeMaxLength(props.maxLength)

  const f = useField<HTMLInputElement & HTMLTextAreaElement>({
    api,
    def,
    props: {
      label: toText(props.label),
      required: props.required === true,
      disabled: props.disabled === true,
      // A plain field shows its value as text and is never edited.
      readOnly: props.readOnly === true || props.plain === true,
      hint: typeof props.hint === "string" ? props.hint : undefined,
      error: typeof props.error === "string" ? props.error : undefined,
      hideLabel: props.hideLabel === true,
      autofocus: props.autofocus === true,
      excludeFromSubmit: props.excludeFromSubmit === true,
      visible: (props as { visible?: unknown }).visible !== false,
      changeAction: props.changeAction,
    },
  })

  // Mirror state (X6, TS `internalValue`): the draft follows the external value unless focused.
  const external = toText(props.value)
  const bound = isDataBinding(def.value)
  const [draft, setDraft] = useState(external)
  const [seenExternal, setSeenExternal] = useState(external)
  const focusedRef = useRef(false)
  const focusValueRef = useRef(external)
  // A K1 Enter sent from this field, with nothing typed since: the answer's value is taken.
  const sentRef = useRef(false)
  if (external !== seenExternal) {
    setSeenExternal(external)
    if (!focusedRef.current || sentRef.current) {
      setDraft(external)
      if (focusedRef.current) {
        sentRef.current = false
        focusValueRef.current = external
      }
    }
  }
  const draftRef = useRef(draft)
  draftRef.current = draft
  const externalRef = useRef(external)
  externalRef.current = external

  const commitIfChanged = (): void => {
    const value = draftRef.current
    if (value === focusValueRef.current) return
    focusValueRef.current = value
    void f.commit(value)
  }

  const keys = useFieldKeys(f, api, {
    enterAction: props.enterAction,
    enterBehavior: props.enterBehavior,
    escapeAction: props.escapeAction,
    multiline,
    getValue: () => draftRef.current,
  })

  const selectAll = !f.readOnly && (props.selectAllOnFocus ?? !multiline)

  const onChange = (event: ChangeEvent<TextControl>): void => {
    if (f.readOnly || f.disabled) return
    const value = event.target.value
    sentRef.current = false
    setDraft(value)
    draftRef.current = value
    api.write("value", value)
    f.onEdit()
  }

  const [focused, setFocused] = useState(false)
  const onFocus = (event: FocusEvent<TextControl>): void => {
    focusedRef.current = true
    setFocused(true)
    focusValueRef.current = draftRef.current
    if (selectAll) {
      const el = event.currentTarget
      setTimeout(() => el.select(), 0)
    }
  }

  const onBlur = (): void => {
    focusedRef.current = false
    setFocused(false)
    sentRef.current = false
    commitIfChanged()
    f.onBlur()
    // Once editing ends, the data model is the source of truth again.
    if (bound && draftRef.current !== externalRef.current) setDraft(externalRef.current)
  }

  const onClick = (event: MouseEvent<TextControl>): void => {
    if (selectAll && document.activeElement !== event.currentTarget) event.currentTarget.select()
  }

  const onKeyDown = (event: KeyboardEvent<TextControl>): void => {
    const k1Enter =
      event.key === "Enter" &&
      !event.defaultPrevented &&
      !event.nativeEvent.isComposing &&
      (!multiline || event.ctrlKey || event.metaKey)
    // changeAction is dispatched before the Enter behaviour (a Form submit).
    if (k1Enter) commitIfChanged()
    keys.onKeyDown(event)
    if (k1Enter && bound) sentRef.current = true
  }

  const shortcutSpec: unknown = multiline ? undefined : props.shortcut
  const chord = useMemo(() => parseShortcut(shortcutSpec), [shortcutSpec])
  const mac = isMacPlatform()
  useEffect(() => {
    if (chord === null && typeof shortcutSpec === "string" && shortcutSpec.trim() !== "") {
      warnOnce(
        `${where}/shortcut`,
        `[a2ui] TextField #${where}: invalid shortcut ${JSON.stringify(shortcutSpec)} (catalog.md C19)`
      )
    }
  }, [chord, shortcutSpec, where])
  const elementRef = f.elementRef
  const disabledRef = useRef(f.disabled)
  disabledRef.current = f.disabled
  useEffect(() => {
    if (chord === null) return
    const focusField = (el: TextControl): void => {
      el.focus()
      el.select()
    }
    const onKey = (event: globalThis.KeyboardEvent): void => {
      if (event.defaultPrevented || event.isComposing || !matchesShortcut(chord, event)) return
      const el = elementRef.current
      if (el === null || disabledRef.current || isObscured(el)) return
      event.preventDefault()
      if (el.getClientRects().length > 0) {
        focusField(el)
        return
      }
      // Not laid out: a collapsed container (TopBar centerCollapse) reveals it, then it is focused.
      el.dispatchEvent(new CustomEvent("a2ui-reveal", { bubbles: true }))
      requestAnimationFrame(() => focusField(el))
    }
    document.addEventListener("keydown", onKey)
    return () => document.removeEventListener("keydown", onKey)
  }, [chord, elementRef])

  // obscured: the eye toggle keeps the caret where it was. The layout effect runs after every
  // render and restores a selection saved by the toggle (the input type change resets it).
  const [shown, setShown] = useState(false)
  const selectionRef = useRef<{ start: number; end: number } | null>(null)
  useLayoutEffect(() => {
    const saved = selectionRef.current
    const el = f.elementRef.current
    selectionRef.current = null
    if (saved === null || el === null || document.activeElement !== el) return
    el.setSelectionRange(saved.start, saved.end)
  })

  const toggleShown = (): void => {
    const el = f.elementRef.current
    if (el !== null && el.selectionStart !== null && el.selectionEnd !== null) {
      selectionRef.current = { start: el.selectionStart, end: el.selectionEnd }
    }
    setShown((value) => !value)
  }

  const common = {
    ref: f.elementRef,
    ...f.controlProps,
    ...(chord !== null ? { "aria-keyshortcuts": ariaKeyShortcuts(chord, mac) } : {}),
    value: draft,
    placeholder: typeof props.placeholder === "string" ? props.placeholder : undefined,
    disabled: f.disabled,
    readOnly: f.readOnly,
    maxLength,
    onChange,
    onFocus,
    onBlur,
    onClick,
    onKeyDown,
  }
  const icon =
    props.icon === undefined || multiline
      ? null
      : renderIcon(props.icon, {
          size: 16,
          className:
            "text-muted-foreground pointer-events-none absolute top-1/2 left-3 -translate-y-1/2",
        })
  const hint =
    chord !== null && !focused && draft === "" ? (
      <kbd
        aria-hidden="true"
        data-slot="text-field-shortcut"
        className="text-muted-foreground bg-muted pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 rounded border px-1.5 font-sans text-xs leading-5"
      >
        {shortcutLabel(chord, mac)}
      </kbd>
    ) : null
  const controlClass = cn(
    f.readOnly && READ_ONLY_CLASSES,
    icon !== null && "pl-9",
    chord !== null && variant !== "obscured" && "pr-16"
  )

  if (props.plain === true) {
    const placeholder = typeof props.placeholder === "string" ? props.placeholder : ""
    const valueAction = props.valueAction
    let shown: ReactNode
    if (external === "") {
      shown = (
        <span className="text-muted-foreground">{placeholder === "" ? "\u2014" : placeholder}</span>
      )
    } else if (valueAction !== undefined) {
      shown = (
        <button
          type="button"
          id={f.ids.control}
          // The name is the label and the value, as a field's would be.
          aria-labelledby={f.hideLabel ? undefined : `${f.ids.label} ${f.ids.control}-value`}
          aria-label={f.hideLabel && f.label !== "" ? `${f.label} ${external}` : undefined}
          data-slot="text-field-value-action"
          disabled={f.disabled}
          className={buttonClasses(
            "link",
            "md",
            "h-auto min-h-0 justify-start px-0 py-0 text-left font-normal whitespace-normal"
          )}
          onClick={() => void api.dispatch(valueAction, { context: { value: external } })}
        >
          <span id={`${f.ids.control}-value`}>{external}</span>
        </button>
      )
    } else {
      shown = external
    }
    return (
      <FieldShell field={f}>
        <div
          data-slot="text-field-plain"
          {...(external === "" ? { "data-empty": "" } : {})}
          className={cn(
            "flex min-h-control items-center text-sm break-words",
            multiline && "items-start whitespace-pre-line"
          )}
        >
          {f.hideLabel && f.label !== "" && valueAction === undefined ? (
            <span className="sr-only">{f.label} </span>
          ) : null}
          {shown}
        </div>
      </FieldShell>
    )
  }

  let control: ReactNode
  if (variant === "longText") {
    control = <Textarea {...common} rows={rows} className={controlClass} />
  } else if (variant === "number") {
    control = <Input {...common} type="text" inputMode="decimal" className={controlClass} />
  } else if (variant === "obscured") {
    const toggle = !f.readOnly && !f.disabled
    control = (
      <>
        <Input
          {...common}
          type={shown ? "text" : "password"}
          className={cn(controlClass, toggle && "pr-10")}
        />
        {toggle ? (
          <UiButton
            type="button"
            variant="ghost"
            size="icon"
            data-slot="password-toggle"
            aria-controls={f.ids.control}
            className="absolute right-0 top-0 h-full w-10 hover:bg-transparent"
            onMouseDown={(event) => event.preventDefault()}
            onClick={toggleShown}
          >
            {renderIcon(shown ? "visibilityOff" : "visibility", {
              size: 16,
              className: "text-muted-foreground",
            })}
            <span className="sr-only">
              {shown ? t("form.hidePassword") : t("form.showPassword")}
            </span>
          </UiButton>
        ) : null}
      </>
    )
  } else {
    control = <Input {...common} type={inputType} className={controlClass} />
  }

  // The obscured variant's eye toggle sits where the hint would; a password gets no hint.
  const shownHint = variant === "obscured" ? null : hint
  if (icon !== null || variant === "obscured" || shownHint !== null || chord !== null) {
    control = (
      <div className="relative">
        {icon}
        {control}
        {shownHint}
      </div>
    )
  }

  return <FieldShell field={f}>{control}</FieldShell>
}
