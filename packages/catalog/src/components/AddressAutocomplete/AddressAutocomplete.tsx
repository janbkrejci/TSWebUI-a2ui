import type { JsonValue } from "@tswebui/protocol/types"
import type { WidgetProps } from "@tswebui/renderer/react"
import type { Address } from "@tswebui/schemas/components/AddressAutocomplete/address"
import type { AddressAutocompleteDef } from "@tswebui/schemas/components/AddressAutocomplete/schema"
import {
  type ChangeEvent,
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import { FieldShell } from "../../field/FieldShell"
import { useFieldKeys } from "../../field/keys"
import { useField } from "../../field/useField"
import { cn } from "../../lib/cn"
import { useAgentUrl } from "../../runtime/agentUrl"
import { renderIcon } from "../../runtime/icons"
import { useT } from "../../runtime/strings"
import { Input } from "../../ui/input"
import { Popover, PopoverAnchor, PopoverContent } from "../../ui/popover"
import {
  fetchAddress,
  fetchSuggestions,
  normalizeRuianUrl,
  parseAddress,
  type Suggestion,
} from "./ruianClient"

/** RU `index.html`: 3 characters, 300 ms. */
const DEFAULT_MIN_CHARS = 3
const DEFAULT_DEBOUNCE_MS = 300

/** Read-only look (TS `getFieldClasses`), as TextField. */
const READ_ONLY_CLASSES = "focus-visible:ring-0 shadow-none cursor-default"

type Status = "idle" | "loading" | "noResults" | "unavailable"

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

function normalizeMinChars(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 1
    ? Math.floor(value)
    : DEFAULT_MIN_CHARS
}

function normalizeDebounce(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? value
    : DEFAULT_DEBOUNCE_MS
}

/**
 * AddressAutocomplete (C34): a Czech RÚIAN address picker. A port of RU `index.html` (debounced
 * suggestions, detail fetch, three formatted lines) as an ARIA combobox: a text input with
 * `aria-activedescendant` over a listbox. ArrowUp/ArrowDown move, Enter or a click picks a
 * suggestion, Escape closes the list and never clears (D18). A pick fetches the detail and writes
 * the Address and commits; typing after a pick writes null and commits once.
 *
 * Fixes against RU: no `innerHTML`, all upstream text is rendered as React text (B34); the kod is
 * validated before it reaches a URL (B35); only the configured proxy is called, there is no direct
 * VDP fallback (B38); stale responses are discarded by a request sequence plus AbortController.
 */
export function AddressAutocomplete({
  props,
  def,
  api,
}: WidgetProps<AddressAutocompleteDef>): ReactNode {
  const t = useT()
  const where = `${api.surfaceId}/${api.componentId}`

  const f = useField<HTMLInputElement>({
    api,
    def,
    props: {
      label: toText(props.label),
      required: props.required === true,
      disabled: props.disabled === true,
      readOnly: props.readOnly === true,
      hint: typeof props.hint === "string" ? props.hint : undefined,
      error: typeof props.error === "string" ? props.error : undefined,
      hideLabel: props.hideLabel === true,
      autofocus: props.autofocus === true,
      excludeFromSubmit: props.excludeFromSubmit === true,
      visible: (props as { visible?: unknown }).visible !== false,
      changeAction: props.changeAction,
    },
  })

  const minChars = normalizeMinChars(props.minChars)
  const debounceMs = normalizeDebounce(props.debounceMs)
  const ruianUrl = useAgentUrl(normalizeRuianUrl(props.ruianUrl))
  useEffect(() => {
    if (props.minChars !== undefined && minChars !== props.minChars) {
      warnOnce(`${where}/minChars`, `[a2ui] AddressAutocomplete #${where}: invalid minChars`)
    }
    if (props.debounceMs !== undefined && debounceMs !== props.debounceMs) {
      warnOnce(`${where}/debounceMs`, `[a2ui] AddressAutocomplete #${where}: invalid debounceMs`)
    }
  }, [props.minChars, props.debounceMs, minChars, debounceMs, where])

  // Mirror state (X6): an external change always replaces the value; the input text follows it
  // only while the input is not focused.
  const rawValue: unknown = props.value ?? null
  const externalKey = JSON.stringify(rawValue)
  // biome-ignore lint/correctness/useExhaustiveDependencies: the value is keyed by its JSON so an equal re-resolved object keeps the memo.
  const external = useMemo(() => parseAddress(rawValue), [externalKey])
  useEffect(() => {
    if (rawValue !== null && external === null) {
      warnOnce(
        `${where}/value`,
        `[a2ui] AddressAutocomplete #${where}: value is not an Address, treated as null`
      )
    }
  }, [rawValue, external, where])

  const focusedRef = useRef(false)
  const [current, setCurrent] = useState<Address | null>(external)
  const [text, setText] = useState(external?.text ?? "")
  const [seenExternal, setSeenExternal] = useState(externalKey)
  if (externalKey !== seenExternal) {
    setSeenExternal(externalKey)
    setCurrent(external)
    if (!focusedRef.current) setText(external?.text ?? "")
  }
  const currentRef = useRef(current)
  currentRef.current = current

  const [suggestions, setSuggestions] = useState<Suggestion[]>([])
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const [status, setStatus] = useState<Status>("idle")

  const seqRef = useRef(0)
  const abortRef = useRef<AbortController | null>(null)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  /** Drops the pending debounce and the request in flight; later responses are stale. */
  const cancel = (): void => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
    abortRef.current?.abort()
    abortRef.current = null
    seqRef.current++
  }
  useEffect(
    () => () => {
      if (timerRef.current !== null) clearTimeout(timerRef.current)
      timerRef.current = null
      abortRef.current?.abort()
      abortRef.current = null
      seqRef.current++
    },
    []
  )

  /** Starts a request: returns its sequence number and signal. */
  const begin = (): { seq: number; signal: AbortSignal } => {
    cancel()
    const controller = new AbortController()
    abortRef.current = controller
    return { seq: seqRef.current, signal: controller.signal }
  }

  const keys = useFieldKeys(f, api, {
    enterAction: props.enterAction,
    enterBehavior: props.enterBehavior,
    escapeAction: props.escapeAction,
    getValue: () => currentRef.current as JsonValue,
  })

  const locked = f.readOnly || f.disabled

  const write = (next: Address | null): void => {
    if (locked) return
    setCurrent(next)
    currentRef.current = next
    api.write("value", next)
    f.onEdit()
    void f.commit(next)
  }

  const closeList = (): void => {
    setOpen(false)
    setActive(-1)
  }

  const search = async (q: string): Promise<void> => {
    const { seq, signal } = begin()
    setStatus("loading")
    const result = await fetchSuggestions(ruianUrl, q, signal)
    if (seq !== seqRef.current) return
    abortRef.current = null
    if (result.ok && result.value.length > 0) {
      setSuggestions(result.value)
      setOpen(true)
      setActive(-1)
      setStatus("idle")
      return
    }
    setSuggestions([])
    closeList()
    if (result.ok || result.reason === "notFound") setStatus("noResults")
    else if (result.reason === "unavailable") setStatus("unavailable")
  }

  const onChange = (event: ChangeEvent<HTMLInputElement>): void => {
    if (locked) return
    const value = event.target.value
    setText(value)
    // An address is only valid when chosen: typing after a selection clears it.
    if (currentRef.current !== null) write(null)
    cancel()
    const q = value.trim()
    if (q.length < minChars) {
      setSuggestions([])
      closeList()
      setStatus("idle")
      return
    }
    timerRef.current = setTimeout(() => {
      timerRef.current = null
      void search(q)
    }, debounceMs)
  }

  const select = async (suggestion: Suggestion): Promise<void> => {
    if (locked) return
    closeList()
    setSuggestions([])
    setText(suggestion.text)
    const { seq, signal } = begin()
    setStatus("loading")
    const result = await fetchAddress(ruianUrl, suggestion.kod, signal)
    if (seq !== seqRef.current) return
    abortRef.current = null
    if (result.ok) {
      setStatus("idle")
      setText(result.value.text)
      write(result.value)
    } else if (result.reason !== "aborted") {
      setStatus("unavailable")
    }
  }

  const panelShown = open || status !== "idle"
  const n = suggestions.length

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.nativeEvent.isComposing) return
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (locked || n === 0) return
      event.preventDefault()
      setOpen(true)
      if (event.key === "ArrowDown") setActive((i) => (i + 1) % n)
      else setActive((i) => (i <= 0 ? n - 1 : i - 1))
      return
    }
    if (event.key === "Enter" && open) {
      event.preventDefault()
      const suggestion = active >= 0 ? suggestions[active] : undefined
      if (suggestion !== undefined) void select(suggestion)
      return
    }
    if (event.key === "Escape" && panelShown) {
      // K2 (1): the open list closes first; the text and the value stay (D18).
      event.preventDefault()
      closeList()
      if (status !== "loading") setStatus("idle")
      return
    }
    keys.onKeyDown(event)
  }

  const onBlur = (): void => {
    focusedRef.current = false
    closeList()
    if (status !== "loading") setStatus("idle")
    f.onBlur()
  }

  const listId = `${f.ids.control}-listbox`
  const optionId = (index: number): string => `${f.ids.control}-option-${index}`
  const placeholder = toText(props.placeholder) || t("ruian.placeholder")

  let statusText = ""
  if (status === "loading") statusText = t("ruian.loading")
  else if (status === "noResults") statusText = t("ruian.noResults")
  else if (status === "unavailable") statusText = t("ruian.unavailable")

  return (
    <FieldShell field={f}>
      {/* The panel portals into the overlay layer, so no clipping container cuts it off and it
          flips above the field when there is no room below. Focus stays in the input. */}
      <Popover open={panelShown}>
        <PopoverAnchor asChild>
          <div className="relative w-full">
            <Input
              ref={f.elementRef}
              {...f.controlProps}
              role="combobox"
              aria-autocomplete="list"
              aria-expanded={open}
              aria-controls={open ? listId : undefined}
              aria-activedescendant={open && active >= 0 ? optionId(active) : undefined}
              autoComplete="off"
              value={text}
              placeholder={placeholder}
              disabled={f.disabled}
              readOnly={f.readOnly}
              onChange={onChange}
              onKeyDown={onKeyDown}
              onFocus={() => {
                focusedRef.current = true
              }}
              onBlur={onBlur}
              className={cn(f.readOnly && READ_ONLY_CLASSES)}
            />
          </div>
        </PopoverAnchor>
        {panelShown && (
          <PopoverContent
            data-slot="address-panel"
            aria-label={f.label || placeholder}
            align="start"
            className="w-(--radix-popover-trigger-width) p-0"
            onOpenAutoFocus={(event) => event.preventDefault()}
            onCloseAutoFocus={(event) => event.preventDefault()}
          >
            {statusText !== "" && (
              <div
                role="status"
                aria-live="polite"
                data-status={status}
                className={cn(
                  "flex items-center gap-2 px-3 py-2 text-sm",
                  status === "unavailable" ? "text-destructive" : "text-muted-foreground"
                )}
              >
                {status === "loading" &&
                  renderIcon("refresh", { size: 16, className: "animate-spin" })}
                {statusText}
              </div>
            )}
            {open && (
              <ul
                role="listbox"
                id={listId}
                aria-label={f.label || placeholder}
                className="max-h-64 overflow-y-auto p-1"
              >
                {suggestions.map((suggestion, index) => (
                  <li
                    key={`${suggestion.kod}-${index}`}
                    role="option"
                    id={optionId(index)}
                    aria-selected={index === active}
                    className={cn(
                      "cursor-pointer rounded-sm px-2 py-1.5 text-sm",
                      index === active && "bg-accent text-accent-foreground"
                    )}
                    onMouseDown={(event) => event.preventDefault()}
                    onMouseEnter={() => setActive(index)}
                    onClick={() => {
                      void select(suggestion)
                    }}
                  >
                    {suggestion.text}
                  </li>
                ))}
              </ul>
            )}
          </PopoverContent>
        )}
      </Popover>
      {props.showDetail === true && current !== null && (
        <div data-detail="" className="mt-1 text-sm text-muted-foreground">
          <div>{current.line1}</div>
          {current.line2 !== "" && <div>{current.line2}</div>}
          <div>{current.line3}</div>
        </div>
      )}
    </FieldShell>
  )
}
