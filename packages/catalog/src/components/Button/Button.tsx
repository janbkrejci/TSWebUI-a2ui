import type { Action, JsonValue } from "@tswebui/protocol/types"
import { useFormApi, type WidgetProps } from "@tswebui/renderer/react"
import { type ButtonFormRole, FORM_ROLES } from "@tswebui/schemas/components/Button/constants"
import type { ButtonDef, ButtonMenuTone } from "@tswebui/schemas/components/Button/schema"
import { ChevronDownIcon, EllipsisIcon } from "lucide-react"
import {
  type MouseEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react"
import { LABEL_SLOT_CLASS, MESSAGE_SLOT_CLASS } from "../../field/FieldShell"
import { FORM_ROLE_ATTR } from "../../field/keys"
import { cn } from "../../lib/cn"
import { renderIcon } from "../../runtime/icons"
import { useT } from "../../runtime/strings"
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "../../ui/alert-dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../../ui/dropdown-menu"
import { Tooltip, TooltipContent, TooltipTrigger } from "../../ui/tooltip"
import {
  type ActionSnapshot,
  type ConfirmationButtonSpec,
  captureContext,
  groupByPosition,
  normalizeConfirmationButtons,
} from "./confirmation"
import { useFormButtonContext } from "./formButtonContext"
import { useChildIconLabel } from "./iconLabel"
import {
  ariaKeyShortcuts,
  hasCommandModifier,
  isEditableTarget,
  isMacPlatform,
  isObscured,
  matchesShortcut,
  parseShortcut,
  shortcutLabel,
} from "./shortcut"
import { buttonClasses, normalizeSize, normalizeVariant } from "./variants"

/** Disabled look for the aria-disabled approach (the native `disabled` attribute is not used). */
const DISABLED_CLASSES = "aria-disabled:cursor-not-allowed aria-disabled:opacity-50"

function nonEmptyString(value: unknown): string | undefined {
  return typeof value === "string" && value !== "" ? value : undefined
}

function labelOf(accessibility: unknown): string | undefined {
  if (typeof accessibility !== "object" || accessibility === null) return undefined
  return nonEmptyString((accessibility as { label?: unknown }).label)
}

function normalizeRole(value: unknown): ButtonFormRole {
  return typeof value === "string" && (FORM_ROLES as readonly string[]).includes(value)
    ? (value as ButtonFormRole)
    : "none"
}

/** True when the author's event context declares `key` (author `data` wins, catalog.md §5.5.3). */
function authorContextHas(action: Action | undefined, key: string): boolean {
  if (action === undefined || !("event" in action)) return false
  const context = action.event.context
  return typeof context === "object" && context !== null && Object.hasOwn(context, key)
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

/** A menu item after normalization; dynamic values are already resolved by the binding map. */
type MenuItemSpec = {
  readonly index: number
  readonly label: string
  readonly icon: unknown
  readonly action: Action
  readonly tone: ButtonMenuTone
  readonly confirmation: Record<string, unknown> | undefined
  readonly disabled: boolean
  readonly disabledReason: string | undefined
}

/** Tolerant: items without a string label or an action object are dropped; none left is no menu. */
function normalizeMenu(value: unknown): MenuItemSpec[] | undefined {
  if (!Array.isArray(value)) return undefined
  const items: MenuItemSpec[] = []
  value.forEach((raw: unknown, index) => {
    if (!isObject(raw) || typeof raw.label !== "string" || !isObject(raw.action)) return
    items.push({
      index,
      label: raw.label,
      icon: raw.icon,
      action: raw.action as Action,
      tone: raw.tone === "danger" ? "danger" : "default",
      confirmation: isObject(raw.confirmation) ? raw.confirmation : undefined,
      disabled: raw.disabled === true,
      disabledReason: nonEmptyString(raw.disabledReason),
    })
  })
  return items.length > 0 ? items : undefined
}

/** The open confirmation dialog: the captured action and the config (the Button's or an item's). */
type DialogState = ActionSnapshot & { readonly config: Record<string, unknown> }

const GROUP_CLASSES = "flex items-center gap-2"

const warned = new Set<string>()

function warnOnce(key: string, message: string): void {
  if (warned.has(key)) return
  warned.add(key)
  console.warn(message)
}

/**
 * Button (C18): dispatches its action; checks, `disabled`, `loading` and a pending dispatch block
 * it. Blocking uses `aria-disabled` plus a click guard instead of the native `disabled`
 * attribute, so the tooltip still works and focus stays on the button. With `confirmation` the
 * click captures the action context and opens an AlertDialog; a `confirm` dialog button
 * dispatches the captured action (TS `pendingData`, `handleConfirmationAction`). A `shortcut`
 * (`mod+k`) runs the same activation on a document keydown unless the button is blocked or an
 * open modal lies above it; it is shown in the tooltip and in `aria-keyshortcuts`.
 *
 * `disabledReason` (U5) is shown while the button is blocked, in the same tooltip on hover and on
 * keyboard focus, and linked through `aria-describedby`. Because the button is never natively
 * disabled it keeps pointer events and its tab stop, so it needs no focusable wrapper.
 *
 * With `menu` and `menuLabel` the trigger shows that text and a chevron instead (its accessible
 * name the text unless `accessibility.label` is set).
 *
 * With `menu` the button is a "…" trigger of a DropdownMenu (Radix: Enter, Space, ArrowDown and a
 * click open it, the arrows move, Escape closes it and is handled before the RF10 overlay stack).
 * `child`, `action`, `confirmation`, `formRole` and `shortcut` are ignored then; an item with a
 * `confirmation` opens the same dialog with the item's action captured at selection.
 */
export function Button({ props, api }: WidgetProps<ButtonDef>): ReactNode {
  const t = useT()
  const form = useFormApi()
  const { dataPath, inCell } = useFormButtonContext()
  const describedById = useId()
  const reasonId = useId()
  const menu = normalizeMenu(props.menu)
  // A labelled menu trigger ('Print ▾'): its text and a chevron instead of the '…' icon.
  const menuLabel = menu === undefined ? undefined : nonEmptyString(props.menuLabel)

  const variant = normalizeVariant(props.variant)
  const size = normalizeSize(props.size)
  const role = menu === undefined ? normalizeRole(props.formRole) : "none"
  const label = labelOf((props as { accessibility?: unknown }).accessibility)
  const tooltip = nonEmptyString(props.tooltip)
  // A failing check without any message (its rule has none and its function returns none)
  // shows the generic text, so the tooltip and aria-describedby never read "".
  const invalidValue = t("form.invalidValue")
  const failing = api.validation.errors.map((message) => (message === "" ? invalidValue : message))
  const checkMessage = failing[0]
  const shortcutProp = menu === undefined ? props.shortcut : undefined
  const chord = useMemo(() => parseShortcut(shortcutProp), [shortcutProp])
  const mac = useMemo(() => isMacPlatform(), [])
  const shortcutText = chord === null ? undefined : shortcutLabel(chord, mac)
  const disabledReason = nonEmptyString(props.disabledReason)
  const loadingProp = props.loading === true
  const [pending, setPending] = useState(false)
  const busy = loadingProp || pending
  const blocked = props.disabled === true || !api.validation.valid || busy
  // A spinner explains itself; the reason is for a button that is blocked for another cause.
  const reasonShown = blocked && !busy && disabledReason !== undefined
  const tooltipText =
    checkMessage ??
    (reasonShown ? disabledReason : undefined) ??
    (tooltip !== undefined && shortcutText !== undefined
      ? `${tooltip} (${shortcutText})`
      : (tooltip ?? shortcutText))

  const [tooltipOpen, setTooltipOpen] = useState(false)
  const [dialog, setDialog] = useState<DialogState | null>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  // A trigger that becomes blocked (loading, a failing check) closes its menu.
  useEffect(() => {
    if (blocked) setMenuOpen(false)
  }, [blocked])
  const buttonRef = useRef<HTMLButtonElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const pendingRef = useRef(false)
  const mountedRef = useRef(true)
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const block = typeof props.block === "boolean" ? props.block : inCell && size !== "icon"
  // Author label, then the icon-size tooltip, then the registry label of a sole Icon child (X10).
  const iconLabel = useChildIconLabel(props.child, api.scope)
  const accessibleName =
    menu !== undefined
      ? (label ?? menuLabel ?? t("button.moreActions"))
      : (label ?? (size === "icon" ? tooltip : undefined) ?? iconLabel)

  const where = `${api.surfaceId}/${api.componentId}`
  useEffect(() => {
    if (menu === undefined && size === "icon" && label === undefined && tooltip === undefined) {
      warnOnce(
        where,
        `[a2ui] Button #${where}: icon-only button without accessibility.label or tooltip (catalog.md C18)`
      )
    }
  }, [menu, size, label, tooltip, where])
  const menuShortcut = menu !== undefined && typeof props.shortcut === "string"
  useEffect(() => {
    if (menuShortcut) {
      warnOnce(
        `${where}:menu-shortcut`,
        `[a2ui] Button #${where}: shortcut is ignored on a menu button (catalog.md C18)`
      )
    }
  }, [menuShortcut, where])
  const shortcutSpec: unknown = props.shortcut
  useEffect(() => {
    if (chord === null && typeof shortcutSpec === "string" && shortcutSpec.trim() !== "") {
      warnOnce(
        `${where}:shortcut:${shortcutSpec}`,
        `[a2ui] Button #${where}: invalid shortcut ${JSON.stringify(shortcutSpec)} (catalog.md C18)`
      )
    }
  }, [chord, shortcutSpec, where])

  const action = props.action
  const confirmation =
    menu === undefined && isObject(props.confirmation) ? props.confirmation : undefined
  const runAction = useCallback(
    async (
      target: Action | undefined,
      extra: Record<string, JsonValue> | undefined
    ): Promise<void> => {
      pendingRef.current = true
      setPending(true)
      try {
        await api.dispatch(target, extra === undefined ? undefined : { context: extra })
      } finally {
        pendingRef.current = false
        if (mountedRef.current) setPending(false)
      }
    },
    [api]
  )

  /** What a click does once the button is not blocked; the shortcut runs it too. */
  const activate = (): void => {
    let extra: Record<string, JsonValue> | undefined
    if (form !== null && role !== "none") {
      // submit always runs the gate now, so the dialog opens only for a valid Form. cancel and
      // reset with a confirmation defer it to the confirm click: dismissing keeps the state.
      if (role === "submit" || confirmation === undefined) {
        const result = form.requestSubmit(role)
        if (!result.ok) {
          // uploadPending: no dispatch; the Form announces pending uploads.
          if (result.reason === "invalid") form.focusFirstInvalid()
          return
        }
      }
      if (dataPath !== undefined && !authorContextHas(action, "data")) {
        const data = form.collectData(dataPath)
        if (data !== undefined) extra = { data }
      }
    }
    if (confirmation === undefined) {
      void runAction(action, extra)
      return
    }
    const snapshot = captureContext(action, (value) => api.resolve(value))
    setDialog({
      action: snapshot.action,
      context: { ...snapshot.context, ...extra },
      config: confirmation,
    })
  }

  const onMenuSelect = (item: MenuItemSpec): void => {
    // Close first: the dispatch below blocks the trigger, which must not keep the menu open.
    setMenuOpen(false)
    if (blocked || pendingRef.current || item.disabled) return
    if (item.confirmation === undefined) {
      void runAction(item.action, undefined)
      return
    }
    const snapshot = captureContext(item.action, (value) => api.resolve(value))
    setDialog({ action: snapshot.action, context: snapshot.context, config: item.confirmation })
  }

  const onClick = (event: MouseEvent<HTMLButtonElement>): void => {
    if (blocked || pendingRef.current) {
      event.preventDefault()
      return
    }
    // A menu trigger only opens its menu (Radix handles that); it has no action of its own.
    if (menu !== undefined) return
    activate()
  }

  // The listener is registered once per chord and reads the current render through this ref.
  const latestRef = useRef({ activate, blocked, dialogOpen: dialog !== null })
  latestRef.current = { activate, blocked, dialogOpen: dialog !== null }
  useEffect(() => {
    if (chord === null) return
    const onKey = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || event.isComposing || !matchesShortcut(chord, event)) return
      if (!hasCommandModifier(chord) && isEditableTarget(event.target)) return
      const latest = latestRef.current
      if (latest.blocked || pendingRef.current || latest.dialogOpen) return
      if (isObscured(buttonRef.current)) return
      // Also stops the browser's own binding and a second Button with the same shortcut.
      event.preventDefault()
      latest.activate()
    }
    document.addEventListener("keydown", onKey)
    return () => document.removeEventListener("keydown", onKey)
  }, [chord])

  const onDialogButton = (spec: ConfirmationButtonSpec): void => {
    const snapshot = dialog
    setDialog(null)
    if (!spec.confirm) {
      // Own action (D35): context resolved now, the parent action is not dispatched.
      if (spec.action !== undefined) void api.dispatch(spec.action)
      return
    }
    if (snapshot === null) return
    if (form !== null && (role === "cancel" || role === "reset")) {
      const result = form.requestSubmit(role)
      if (!result.ok) return
    }
    void runAction(snapshot.action, snapshot.context)
  }

  const renderDialog = (config: Record<string, unknown> | undefined): ReactNode => {
    if (config === undefined) return null
    const groups = groupByPosition(normalizeConfirmationButtons(config.buttons, t))
    const renderGroup = (specs: readonly ConfirmationButtonSpec[]): ReactNode[] =>
      specs.map((spec) => (
        // Dialog buttons are never disabled and never pending (TS `isConfirmation`).
        <button
          key={spec.index}
          type="button"
          data-slot="confirmation-button"
          data-variant={spec.variant}
          {...(spec.confirm ? { "data-confirm": "" } : {})}
          className={buttonClasses(spec.variant, "md")}
          onClick={() => onDialogButton(spec)}
        >
          {spec.label}
        </button>
      ))
    return (
      <AlertDialog
        open={dialog !== null}
        onOpenChange={(next) => {
          if (!next) setDialog(null)
        }}
      >
        <AlertDialogContent
          ref={contentRef}
          className="max-w-2xl"
          onOpenAutoFocus={(event) => {
            // No AlertDialogCancel here: focus the first non-confirm button, else the first one.
            event.preventDefault()
            const root = contentRef.current
            const target =
              root?.querySelector<HTMLElement>(
                '[data-slot="confirmation-button"]:not([data-confirm])'
              ) ?? root?.querySelector<HTMLElement>('[data-slot="confirmation-button"]')
            target?.focus()
          }}
          onCloseAutoFocus={(event) => {
            // No AlertDialogTrigger: return focus to the Button explicitly.
            event.preventDefault()
            buttonRef.current?.focus()
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>
              {typeof config.title === "string" ? config.title : ""}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {typeof config.text === "string" ? config.text : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="flex w-full flex-row items-center justify-between gap-2 sm:justify-between">
            <div data-slot="confirmation-left" className={GROUP_CLASSES}>
              {renderGroup(groups.left)}
            </div>
            <div data-slot="confirmation-center" className={GROUP_CLASSES}>
              {renderGroup(groups.center)}
            </div>
            <div data-slot="confirmation-right" className={cn(GROUP_CLASSES, "sm:justify-end")}>
              {renderGroup(groups.right)}
            </div>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    )
  }

  const child: unknown = props.child
  const describedBy = failing.length > 0 ? describedById : reasonShown ? reasonId : undefined
  const buttonSize = menu !== undefined && menuLabel === undefined && size === "md" ? "icon" : size
  const button = (
    <button
      ref={buttonRef}
      type="button"
      data-slot="button"
      data-variant={variant}
      data-size={buttonSize}
      {...(menu !== undefined ? { "data-menu": "" } : {})}
      className={buttonClasses(variant, buttonSize, cn(block && "w-full", DISABLED_CLASSES))}
      {...(blocked ? { "aria-disabled": true, "data-disabled": "" } : {})}
      {...(busy ? { "aria-busy": true } : {})}
      {...(accessibleName !== undefined ? { "aria-label": accessibleName } : {})}
      {...(describedBy !== undefined ? { "aria-describedby": describedBy } : {})}
      {...(role !== "none" ? { [FORM_ROLE_ATTR]: role } : {})}
      {...(chord !== null ? { "aria-keyshortcuts": ariaKeyShortcuts(chord, mac) } : {})}
      onClick={onClick}
    >
      {busy ? (
        <span
          data-slot="button-spinner"
          className="size-4 shrink-0 animate-spin rounded-full border-2 border-current border-t-transparent"
        >
          <span className="sr-only">{t("common.loading")}</span>
        </span>
      ) : null}
      {menu !== undefined ? (
        busy ? null : menuLabel !== undefined ? (
          <>
            <span data-slot="button-menu-label">{menuLabel}</span>
            <ChevronDownIcon aria-hidden="true" focusable="false" />
          </>
        ) : (
          <EllipsisIcon aria-hidden="true" focusable="false" />
        )
      ) : typeof child === "string" && child !== "" ? (
        api.renderChild(child)
      ) : null}
    </button>
  )

  // The tooltip wraps the element the user focuses: the button, or the menu trigger slotted on it.
  const withTooltip = (trigger: ReactNode): ReactNode => (
    <Tooltip
      open={tooltipOpen && tooltipText !== undefined && !menuOpen}
      onOpenChange={setTooltipOpen}
    >
      <TooltipTrigger asChild>{trigger}</TooltipTrigger>
      {tooltipText !== undefined ? <TooltipContent>{tooltipText}</TooltipContent> : null}
    </Tooltip>
  )

  const control =
    menu === undefined ? (
      withTooltip(button)
    ) : (
      <DropdownMenu open={menuOpen} onOpenChange={(next) => setMenuOpen(next && !blocked)}>
        {withTooltip(<DropdownMenuTrigger asChild>{button}</DropdownMenuTrigger>)}
        <DropdownMenuContent align="end" data-slot="button-menu">
          {menu.map((item) => {
            const itemReasonId = `${reasonId}-item-${item.index}`
            const reason = item.disabled ? item.disabledReason : undefined
            return (
              <DropdownMenuItem
                key={item.index}
                data-slot="button-menu-item"
                variant={item.tone === "danger" ? "destructive" : "default"}
                disabled={item.disabled}
                {...(reason !== undefined ? { "aria-describedby": itemReasonId } : {})}
                onSelect={() => onMenuSelect(item)}
              >
                {item.icon !== undefined ? renderIcon(item.icon, { size: 16 }) : null}
                <span className="flex flex-col">
                  <span>{item.label}</span>
                  {reason !== undefined ? (
                    <span
                      id={itemReasonId}
                      data-slot="button-menu-reason"
                      className="text-muted-foreground text-xs"
                    >
                      {reason}
                    </span>
                  ) : null}
                </span>
              </DropdownMenuItem>
            )
          })}
        </DropdownMenuContent>
      </DropdownMenu>
    )

  // `fieldAligned`: the FieldShell's label and message slots as empty spacers around the control.
  const framed =
    props.fieldAligned === true ? (
      <div data-slot="button-field-frame" className={block ? "w-full" : "w-fit"}>
        <div data-slot="button-label-spacer" aria-hidden="true" className={LABEL_SLOT_CLASS} />
        {control}
        <div data-slot="button-message-spacer" aria-hidden="true" className={MESSAGE_SLOT_CLASS} />
      </div>
    ) : (
      control
    )

  return (
    <>
      {framed}
      {failing.length > 0 ? (
        <span id={describedById} className="sr-only">
          {failing.join(". ")}
        </span>
      ) : reasonShown ? (
        <span id={reasonId} data-slot="button-disabled-reason" className="sr-only">
          {disabledReason}
        </span>
      ) : null}
      {renderDialog(dialog?.config ?? confirmation)}
    </>
  )
}
