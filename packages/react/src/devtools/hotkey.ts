/**
 * The protocol inspector is summoned by a key *sequence*, never a chord: Ctrl, Shift, Ctrl,
 * Shift, each pressed and released on its own, with at most SEQUENCE_GAP_MS between one release
 * and the next press. Any other key, a chorded modifier, or a longer gap resets it. Escape hides
 * the panel. Ported from the Omnibus client.
 *
 * The open state is deliberately not persisted (D15: localStorage holds only theme, language and
 * sidebar state); every page load starts with the inspector closed.
 */
import { useEffect, useState } from "react"

export const INSPECTOR_SEQUENCE = ["Control", "Shift", "Control", "Shift"] as const
export const SEQUENCE_GAP_MS = 600

export interface KeyLike {
  readonly key: string
  readonly repeat?: boolean
  readonly ctrlKey: boolean
  readonly shiftKey: boolean
  readonly altKey: boolean
  readonly metaKey: boolean
}

export interface SequenceDetector {
  keydown(e: KeyLike): void
  keyup(e: KeyLike): void
  reset(): void
}

export interface SequenceDetectorOptions {
  readonly onTrigger: () => void
  readonly now?: () => number
  readonly sequence?: readonly string[]
  readonly gapMs?: number
}

/** True when no modifier is set other than the one `e.key` itself is. */
function isClean(e: KeyLike): boolean {
  if (e.altKey || e.metaKey) return false
  if (e.key === "Control") return !e.shiftKey
  if (e.key === "Shift") return !e.ctrlKey
  return !e.ctrlKey && !e.shiftKey
}

export function createSequenceDetector(opts: SequenceDetectorOptions): SequenceDetector {
  const now = opts.now ?? (() => performance.now())
  const sequence = opts.sequence ?? INSPECTOR_SEQUENCE
  const gapMs = opts.gapMs ?? SEQUENCE_GAP_MS

  let step = 0
  let held: string | null = null
  let lastReleaseAt = 0

  const reset = () => {
    step = 0
    held = null
    lastReleaseAt = 0
  }

  return {
    reset,
    keydown(e) {
      if (e.repeat) return
      const advances =
        held === null &&
        e.key === sequence[step] &&
        isClean(e) &&
        (step === 0 || now() - lastReleaseAt <= gapMs)
      if (advances) {
        held = e.key
        return
      }
      reset()
      // The key that broke an attempt may start a fresh one.
      if (e.key === sequence[0] && isClean(e)) held = e.key
    },
    keyup(e) {
      if (held === null || e.key !== held) return
      held = null
      step += 1
      lastReleaseAt = now()
      if (step === sequence.length) {
        reset()
        opts.onTrigger()
      }
    },
  }
}

/**
 * Open state of the inspector, toggled by the key sequence and closed by Escape. The keys are also
 * read in `frame`, the window of an embedded document (same origin).
 */
export function useInspectorHotkey(
  frame: Window | null = null
): readonly [open: boolean, setOpen: (open: boolean) => void] {
  const [open, setOpen] = useState(false)

  useEffect(() => {
    const detector = createSequenceDetector({ onTrigger: () => setOpen((o) => !o) })
    const onKeyDown = (e: KeyboardEvent) => {
      detector.keydown(e)
      if (e.key === "Escape") setOpen(false)
    }
    const onKeyUp = (e: KeyboardEvent) => detector.keyup(e)
    const onBlur = () => detector.reset()
    const targets = frame === null ? [window] : [window, frame]
    for (const target of targets) {
      target.addEventListener("keydown", onKeyDown, true)
      target.addEventListener("keyup", onKeyUp, true)
      target.addEventListener("blur", onBlur)
    }
    return () => {
      for (const target of targets) {
        target.removeEventListener("keydown", onKeyDown, true)
        target.removeEventListener("keyup", onKeyUp, true)
        target.removeEventListener("blur", onBlur)
      }
    }
  }, [frame])

  return [open, setOpen]
}
