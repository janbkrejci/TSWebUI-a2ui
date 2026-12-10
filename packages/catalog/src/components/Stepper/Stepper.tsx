import type { WidgetProps } from "@tswebui/renderer/react"
import type { StepperDef } from "@tswebui/schemas/components/Stepper/schema"
import type { ReactNode } from "react"
import { cn } from "../../lib/cn"
import { renderIcon } from "../../runtime/icons"

export type StepState = "done" | "active" | "todo"

/** Circle token classes per state (X9). Written out literally so Tailwind can scan them. */
export const STATE_CIRCLE_CLASSES: Readonly<Record<StepState, string>> = {
  done: "border-primary bg-primary text-primary-foreground",
  active: "border-primary bg-background text-primary ring-2 ring-primary/20",
  todo: "border-border bg-background text-muted-foreground",
}

/** Title token classes per state (X9). */
export const STATE_TITLE_CLASSES: Readonly<Record<StepState, string>> = {
  done: "text-foreground",
  active: "font-label text-foreground",
  todo: "text-muted-foreground",
}

const LINE_CLASS = "h-0.5 flex-1"
const LINE_DONE_CLASS = "bg-primary"
const LINE_TODO_CLASS = "bg-border"

/** The active index: a finite number (floored), otherwise 0 (C41). */
export function normalizeActive(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.floor(value) : 0
}

/** State of step `i` (Omnibus rules): active ≥ length marks all steps done. */
export function stepState(i: number, active: number, length: number): StepState {
  if (active >= length || i < active) return "done"
  return i === active ? "active" : "todo"
}

function toDisplayString(value: unknown): string {
  if (typeof value === "string") return value
  if (typeof value === "number" || typeof value === "boolean") return String(value)
  return ""
}

function accessibilityLabel(props: unknown): string | undefined {
  const accessibility = (props as { accessibility?: unknown }).accessibility
  if (accessibility === null || typeof accessibility !== "object") return undefined
  const label = (accessibility as { label?: unknown }).label
  return typeof label === "string" && label !== "" ? label : undefined
}

type StepView = { readonly title: string; readonly description: string }

function toStep(raw: unknown): StepView {
  const item = raw !== null && typeof raw === "object" ? (raw as Record<string, unknown>) : {}
  return { title: toDisplayString(item.title), description: toDisplayString(item.description) }
}

function Line({ hidden, done }: { hidden: boolean; done: boolean }): ReactNode {
  return (
    <span
      data-slot="stepper-line"
      data-done={hidden ? undefined : String(done)}
      aria-hidden="true"
      className={cn(LINE_CLASS, hidden ? "invisible" : done ? LINE_DONE_CLASS : LINE_TODO_CLASS)}
    />
  )
}

/** Stepper (catalog.md C41), ported from the Omnibus client's Stepper. Read-only. */
export function Stepper({ props }: WidgetProps<StepperDef>): ReactNode {
  const steps = Array.isArray(props.steps) ? (props.steps as unknown[]).map(toStep) : []
  if (steps.length === 0) return null
  const active = normalizeActive(props.active)
  const allDone = active >= steps.length
  const label = accessibilityLabel(props)

  return (
    <div
      data-slot="stepper"
      role="list"
      {...(label === undefined ? {} : { "aria-label": label })}
      className="flex w-full min-w-0 items-start"
    >
      {steps.map((step, i) => {
        const state = stepState(i, active, steps.length)
        return (
          <div
            key={i}
            role="listitem"
            data-slot="stepper-step"
            data-state={state}
            aria-current={state === "active" ? "step" : undefined}
            className="flex min-w-0 flex-1 flex-col items-center gap-1 text-center"
          >
            <div className="flex w-full items-center">
              <Line hidden={i === 0} done={allDone || i <= active} />
              <span
                data-slot="stepper-circle"
                className={cn(
                  "flex size-7 shrink-0 items-center justify-center rounded-full border text-xs font-label tabular-nums",
                  STATE_CIRCLE_CLASSES[state]
                )}
              >
                {state === "done" ? (
                  <>
                    {renderIcon("check", { size: 14 })}
                    <span className="sr-only">{i + 1}</span>
                  </>
                ) : (
                  i + 1
                )}
              </span>
              <Line hidden={i === steps.length - 1} done={allDone || i < active} />
            </div>
            <span data-slot="stepper-title" className={cn("text-sm", STATE_TITLE_CLASSES[state])}>
              {step.title}
            </span>
            {step.description !== "" ? (
              <span data-slot="stepper-description" className="text-xs text-muted-foreground">
                {step.description}
              </span>
            ) : null}
          </div>
        )
      })}
    </div>
  )
}
