/**
 * The text input state machine of NumberField (C20), shared with MoneyField (C49): the shown
 * value mirrors the external one unless the field is focused, typing writes every text that
 * parses, blur and Enter evaluate the draft, and `changeAction` fires only on a change.
 *
 * It is generic over the value type: a JS `number` (`valueKind: "number"`) or the canonical
 * decimal string of the exact mode (`valueKind: "decimal"`, MoneyField's amount). The codec
 * parses the draft and formats the value; the caller decides what a write and a commit put in
 * the data model.
 */
import type { Action, JsonValue } from "@tswebui/protocol/types"
import type { ImplicitCheck } from "@tswebui/renderer/core/checks"
import type { WidgetApi } from "@tswebui/renderer/react"
import {
  type ChangeEvent,
  type FocusEvent,
  type KeyboardEvent,
  type MouseEvent,
  useRef,
  useState,
} from "react"
import { type EnterBehavior, useFieldKeys } from "../../field/keys"
import type { FieldState } from "../../field/useField"
import type { Translate } from "../../runtime/strings"
import {
  decimalBound,
  decimalInRange,
  filterNumberInput,
  formatLocaleDecimal,
  isExpression,
} from "./number-input"

/**
 * The exact `min`/`max` check of a decimal value (NumberField decimal mode, MoneyField). The
 * comparison runs here on BigInt (`implicitNumeric` would compare through `Number`), so the rule
 * carries a literal boolean condition. The messages are the `form.number*` strings, with the
 * bounds formatted for `locale` with at least `scale` fraction digits.
 */
export function exactRangeCheck(
  value: string | null,
  min: number | undefined,
  max: number | undefined,
  scale: number,
  locale: string,
  t: Translate
): ImplicitCheck | undefined {
  const lo = decimalBound(min)
  const hi = decimalBound(max)
  if (lo === undefined && hi === undefined) return undefined
  const text = (bound: string | undefined): string => {
    if (bound === undefined) return ""
    const digits = Math.max(scale, bound.split(".")[1]?.length ?? 0)
    return formatLocaleDecimal(bound, locale, digits)
  }
  const message =
    lo !== undefined && hi !== undefined
      ? t("form.numberRange", { min: text(lo), max: text(hi) })
      : lo !== undefined
        ? t("form.numberMin", { min: text(lo) })
        : t("form.numberMax", { max: text(hi) })
  const condition = decimalInRange(value, lo, hi)
  return () => ({ condition, message })
}

/** Parsing and formatting of one value type. */
export interface NumberCodec<V> {
  /** The value of the typed text (a number or an expression); `undefined` when it does not parse. */
  parse(text: string): V | undefined
  /** The plain form shown while focused. */
  formatFocused(value: V | null): string
  /** The formatted form shown while blurred. */
  formatBlurred(value: V | null): string
}

export interface NumberInputOptions<V> {
  readonly field: FieldState<HTMLInputElement>
  readonly api: Pick<WidgetApi, "dispatch">
  readonly codec: NumberCodec<V>
  /** The external value (bound or literal), already converted to `V`. */
  readonly external: V | null
  /** The value prop is a DataBinding. */
  readonly bound: boolean
  /** Writes the value to the data model. */
  write(value: V | null): void
  /** Commits a changed value (`changeAction`, Form notification). */
  commit(value: V | null): void
  /** The value the keyboard actions carry in their context (default: the value itself). */
  toJson?: ((value: V | null) => JsonValue) | undefined
  readonly selectAllOnFocus: boolean
  readonly enterAction?: Action | undefined
  readonly enterBehavior?: EnterBehavior | undefined
  readonly escapeAction?: Action | undefined
  /**
   * Blur or Enter on text that does not parse keeps the text visible and writes `null`, with
   * `invalidText` set until the next edit (MoneyField). Without it the field is cleared.
   */
  readonly keepInvalidText?: boolean | undefined
  /** Called whenever `invalidText` changes, so the caller can build a check from it. */
  onInvalidTextChange?: ((invalid: boolean) => void) | undefined
}

export interface NumberInput<V> {
  /** The text the input shows. */
  readonly text: string
  /** The shown value (the last parsed or external one). */
  readonly value: V | null
  /** The kept text does not parse (only with `keepInvalidText`). */
  readonly invalidText: boolean
  readonly inputProps: {
    readonly value: string
    onChange(event: ChangeEvent<HTMLInputElement>): void
    onFocus(event: FocusEvent<HTMLInputElement>): void
    onBlur(): void
    onClick(event: MouseEvent<HTMLInputElement>): void
    onKeyDown(event: KeyboardEvent<HTMLInputElement>): void
  }
}

/** The NumberField input behaviour over the codec of `V` (see the module comment). */
export function useNumberInput<V extends number | string>(
  options: NumberInputOptions<V>
): NumberInput<V> {
  const { field: f, api, codec, external, bound } = options
  const inert = f.readOnly || f.disabled

  const [shown, setShown] = useState<V | null>(external)
  const [seenExternal, setSeenExternal] = useState<V | null>(external)
  const [focused, setFocused] = useState(false)
  const [draft, setDraft] = useState("")
  const [invalidText, setInvalidTextState] = useState(false)
  const setInvalidText = (invalid: boolean): void => {
    if (invalid === invalidText) return
    setInvalidTextState(invalid)
    options.onInvalidTextChange?.(invalid)
  }
  const focusedRef = useRef(false)
  const shownRef = useRef(shown)
  if (external !== seenExternal) {
    setSeenExternal(external)
    if (!focusedRef.current) {
      setShown(external)
      // A foreign value replaces kept invalid text; the own null write after it does not.
      if (external !== shownRef.current) setInvalidText(false)
    }
  }
  shownRef.current = shown
  const draftRef = useRef(draft)
  draftRef.current = draft
  const externalRef = useRef(external)
  externalRef.current = external
  /** The value at focus (or at the last commit), so changeAction fires only on a change. */
  const focusValueRef = useRef<V | null>(external)
  /** The user typed since the field gained focus. */
  const dirtyRef = useRef(false)

  const setDraftText = (text: string): void => {
    draftRef.current = text
    setDraft(text)
  }

  const write = (value: V | null): void => {
    shownRef.current = value
    setShown(value)
    options.write(value)
  }

  const commitIfChanged = (value: V | null): void => {
    if (value === focusValueRef.current) return
    focusValueRef.current = value
    options.commit(value)
  }

  /** Writes the evaluated draft and shows it in the plain form; invalid text clears the field. */
  const normalize = (): V | null => {
    const text = draftRef.current
    const parsed = codec.parse(text)
    const value = parsed ?? null
    if (value !== shownRef.current) write(value)
    if (parsed === undefined && options.keepInvalidText === true && text.trim() !== "") {
      setInvalidText(true)
    } else {
      setDraftText(codec.formatFocused(value))
    }
    return value
  }

  const toJson = (value: V | null): JsonValue =>
    options.toJson === undefined ? value : options.toJson(value)

  const keys = useFieldKeys(f, api, {
    enterAction: options.enterAction,
    enterBehavior: options.enterBehavior,
    escapeAction: options.escapeAction,
    getValue: () =>
      toJson(focusedRef.current ? (codec.parse(draftRef.current) ?? null) : shownRef.current),
    consumeEnter: () => {
      if (inert || !isExpression(draftRef.current)) return false
      if (codec.parse(draftRef.current) === undefined) return false
      commitIfChanged(normalize())
      return true
    },
  })

  const selectAll = !f.readOnly && options.selectAllOnFocus

  const onChange = (event: ChangeEvent<HTMLInputElement>): void => {
    if (inert) return
    const text = filterNumberInput(event.target.value)
    setDraftText(text)
    setInvalidText(false)
    dirtyRef.current = true
    f.onEdit()
    const value = codec.parse(text)
    if (value !== undefined) write(value)
    else if (text.trim() === "") write(null)
  }

  const onFocus = (event: FocusEvent<HTMLInputElement>): void => {
    focusedRef.current = true
    setFocused(true)
    dirtyRef.current = false
    focusValueRef.current = shownRef.current
    // Kept invalid text stays editable as typed.
    if (!invalidText) setDraftText(codec.formatFocused(shownRef.current))
    if (selectAll) {
      const el = event.currentTarget
      setTimeout(() => el.select(), 0)
    }
  }

  const onBlur = (): void => {
    focusedRef.current = false
    setFocused(false)
    if (!inert && dirtyRef.current) {
      commitIfChanged(normalize())
    } else if (bound && shownRef.current !== externalRef.current) {
      // An external change that arrived while focused is applied now.
      setShown(externalRef.current)
    }
    dirtyRef.current = false
    f.onBlur()
  }

  const onClick = (event: MouseEvent<HTMLInputElement>): void => {
    if (selectAll && document.activeElement !== event.currentTarget) event.currentTarget.select()
  }

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    const k1Enter =
      event.key === "Enter" && !event.defaultPrevented && !event.nativeEvent.isComposing
    const text = draftRef.current
    const evaluableExpression = isExpression(text) && codec.parse(text) !== undefined
    // A plain number is normalized first, so changeAction comes before the Enter behaviour and
    // the submit sees the final value. An expression is left to consumeEnter (K1).
    if (k1Enter && !inert && !evaluableExpression && dirtyRef.current) {
      commitIfChanged(normalize())
    }
    keys.onKeyDown(event)
  }

  const text = focused || invalidText ? draft : codec.formatBlurred(shown)

  return {
    text,
    value: shown,
    invalidText,
    inputProps: { value: text, onChange, onFocus, onBlur, onClick, onKeyDown },
  }
}
