/// <reference types="node" />
/**
 * Overlay layering (RF10, D18): z-index parity with tokens.css, portals into the
 * nearest layer, and the Escape stack closing only the innermost overlay.
 */

import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { type ReactNode, useState } from "react"
import { describe, expect, it, vi } from "vitest"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../ui/dialog"
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover"
import {
  OVERLAY_KINDS,
  OVERLAY_Z_INDEX,
  OverlayLayer,
  OverlayProvider,
  overlayZIndex,
  useOverlayEscape,
} from "./overlay"

const tokensCss = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "../styles/tokens.css"),
  "utf8"
)

function pressEscape(key = "Escape"): KeyboardEvent {
  const target = document.activeElement ?? document.body
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })
  act(() => {
    target.dispatchEvent(event)
  })
  return event
}

function host(kind: string): HTMLElement {
  const el = document.querySelector<HTMLElement>(`[data-overlay-portal="${kind}"]`)
  if (el === null) throw new Error(`no ${kind} host`)
  return el
}

function zOf(el: Element): number {
  return Number(getComputedStyle(el).zIndex)
}

function Escapable({ onEscape, active = true }: { onEscape: () => void; active?: boolean }) {
  useOverlayEscape(onEscape, active)
  return null
}

describe("z-index tokens", () => {
  it("mirrors tokens.css and ascends", () => {
    for (const kind of OVERLAY_KINDS) {
      const match = new RegExp(`--z-${kind}:\\s*(\\d+)`).exec(tokensCss)
      expect(match?.[1]).toBeDefined()
      expect(OVERLAY_Z_INDEX[kind]).toBe(Number(match?.[1]))
    }
    const values = OVERLAY_KINDS.map((kind) => OVERLAY_Z_INDEX[kind])
    expect(values).toEqual([...values].sort((a, b) => a - b))
    expect(new Set(values).size).toBe(values.length)
    expect(overlayZIndex("modal")).toBe("var(--z-modal, 50)")
  })
})

describe("portal containers", () => {
  it("portals a popover inside a dialog into the modal layer above the modal", async () => {
    render(
      <OverlayProvider>
        <Dialog open>
          <DialogContent>
            <DialogTitle>Title</DialogTitle>
            <DialogDescription>Description</DialogDescription>
            <OverlayLayer kind="modal">
              <Popover open>
                <PopoverTrigger>Open</PopoverTrigger>
                <PopoverContent>Inner</PopoverContent>
              </Popover>
            </OverlayLayer>
          </DialogContent>
        </Dialog>
        <OverlayLayer kind="window">
          <span>win</span>
        </OverlayLayer>
        <OverlayLayer kind="toast">
          <span>toast</span>
        </OverlayLayer>
      </OverlayProvider>
    )

    const inner = await screen.findByText("Inner")
    await waitFor(() => {
      expect(inner.closest("[data-overlay-portal]")).toBe(host("modal"))
    })
    const dialog = document.querySelector('[data-slot="dialog-content"]')
    expect(dialog?.closest("[data-overlay-portal]")).toBe(host("root"))
    expect(dialog?.contains(host("modal"))).toBe(true)

    expect(zOf(host("modal"))).toBe(OVERLAY_Z_INDEX.popover)
    expect(zOf(host("modal"))).toBeGreaterThan(OVERLAY_Z_INDEX.modal)
    expect(zOf(host("window"))).toBeGreaterThan(OVERLAY_Z_INDEX.window)
    expect(zOf(host("toast"))).toBe(OVERLAY_Z_INDEX.toast)
    expect(zOf(host("toast"))).toBeGreaterThan(zOf(host("modal")))
    expect(getComputedStyle(host("modal")).position).toBe("relative")
  })

  it("puts the root host into the body and a layer's host into its container", async () => {
    const container = document.createElement("div")
    document.body.append(container)
    const view = render(
      <OverlayProvider>
        <OverlayLayer kind="window" container={container}>
          <span>win</span>
        </OverlayLayer>
      </OverlayProvider>
    )
    expect(host("root").parentElement).toBe(document.body)
    expect(host("window").parentElement).toBe(container)
    view.unmount()
    expect(document.querySelector("[data-overlay-portal]")).toBeNull()
    container.remove()
  })

  it("portals into a bare OverlayLayer without a provider", async () => {
    render(
      <OverlayLayer kind="window">
        <Popover open>
          <PopoverTrigger>Open</PopoverTrigger>
          <PopoverContent>Bare</PopoverContent>
        </Popover>
      </OverlayLayer>
    )
    const bare = await screen.findByText("Bare")
    await waitFor(() => {
      expect(bare.closest("[data-overlay-portal]")).toBe(host("window"))
    })
  })
})

describe("Escape stack with Radix", () => {
  function RadixModal({ onLayerEscape }: { onLayerEscape: () => void }) {
    const [dialogOpen, setDialogOpen] = useState(true)
    const [popoverOpen, setPopoverOpen] = useState(true)
    return (
      <OverlayProvider>
        <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
          <DialogContent>
            <DialogTitle>Title</DialogTitle>
            <DialogDescription>Description</DialogDescription>
            <OverlayLayer
              kind="modal"
              open={dialogOpen}
              onEscape={() => {
                onLayerEscape()
                setDialogOpen(false)
              }}
            >
              <Popover open={popoverOpen} onOpenChange={setPopoverOpen}>
                <PopoverTrigger>Open</PopoverTrigger>
                <PopoverContent>Inner</PopoverContent>
              </Popover>
            </OverlayLayer>
          </DialogContent>
        </Dialog>
      </OverlayProvider>
    )
  }

  it("closes the popover first and the dialog second", async () => {
    const onLayerEscape = vi.fn()
    render(<RadixModal onLayerEscape={onLayerEscape} />)
    await screen.findByText("Inner")
    await waitFor(() =>
      expect(screen.getByText("Inner").closest("[data-overlay-portal]")).toBe(host("modal"))
    )

    pressEscape()
    await waitFor(() => expect(screen.queryByText("Inner")).toBeNull())
    expect(document.querySelector('[data-slot="dialog-content"]')).not.toBeNull()

    pressEscape()
    await waitFor(() => expect(document.querySelector('[data-slot="dialog-content"]')).toBeNull())
    // Radix dismissed the dialog and prevented the event, so the stack stayed out.
    expect(onLayerEscape).not.toHaveBeenCalled()
  })

  it("closes a Radix popover before a non-Radix layer", async () => {
    const onEscape = vi.fn()
    function Plain() {
      const [popoverOpen, setPopoverOpen] = useState(true)
      return (
        <OverlayProvider>
          <OverlayLayer kind="modal" onEscape={onEscape}>
            <div role="dialog">
              <Popover open={popoverOpen} onOpenChange={setPopoverOpen}>
                <PopoverTrigger>Open</PopoverTrigger>
                <PopoverContent>Inner</PopoverContent>
              </Popover>
            </div>
          </OverlayLayer>
        </OverlayProvider>
      )
    }
    render(<Plain />)
    await screen.findByText("Inner")

    pressEscape()
    await waitFor(() => expect(screen.queryByText("Inner")).toBeNull())
    expect(onEscape).not.toHaveBeenCalled()

    pressEscape()
    expect(onEscape).toHaveBeenCalledTimes(1)
  })
})

describe("Escape stack", () => {
  it("closes the nested entry before its layer", () => {
    const a = vi.fn()
    const b = vi.fn()
    const view = (open: boolean) => (
      <OverlayProvider>
        <OverlayLayer kind="modal" onEscape={a}>
          <Escapable onEscape={b} active={open} />
        </OverlayLayer>
      </OverlayProvider>
    )
    const { rerender } = render(view(true))

    const first = pressEscape()
    expect(first.defaultPrevented).toBe(true)
    expect(b).toHaveBeenCalledTimes(1)
    expect(a).not.toHaveBeenCalled()

    rerender(view(false))
    pressEscape()
    expect(a).toHaveBeenCalledTimes(1)
    expect(b).toHaveBeenCalledTimes(1)
  })

  it("ranks a child above its layer when both mount together", () => {
    const a = vi.fn()
    const b = vi.fn()
    function Toggle() {
      const [shown, setShown] = useState(false)
      return (
        <>
          <button type="button" onClick={() => setShown(true)}>
            show
          </button>
          {shown && (
            <OverlayLayer kind="modal" onEscape={a}>
              <Escapable onEscape={b} />
            </OverlayLayer>
          )}
        </>
      )
    }
    render(
      <OverlayProvider>
        <Toggle />
      </OverlayProvider>
    )
    fireEvent.click(screen.getByText("show"))
    pressEscape()
    expect(b).toHaveBeenCalledTimes(1)
    expect(a).not.toHaveBeenCalled()
  })

  it("lets the later-activated sibling win", () => {
    const first = vi.fn()
    const second = vi.fn()
    const view = (secondActive: boolean) => (
      <OverlayProvider>
        <Escapable onEscape={second} active={secondActive} />
        <Escapable onEscape={first} />
      </OverlayProvider>
    )
    const { rerender } = render(view(false))
    rerender(view(true))
    pressEscape()
    expect(second).toHaveBeenCalledTimes(1)
    expect(first).not.toHaveBeenCalled()
  })

  it("uses the latest handler without reordering", () => {
    const old = vi.fn()
    const fresh = vi.fn()
    const { rerender } = render(
      <OverlayProvider>
        <Escapable onEscape={old} />
      </OverlayProvider>
    )
    rerender(
      <OverlayProvider>
        <Escapable onEscape={fresh} />
      </OverlayProvider>
    )
    pressEscape()
    expect(fresh).toHaveBeenCalledTimes(1)
    expect(old).not.toHaveBeenCalled()
  })

  it("ignores prevented events, other keys and an empty stack", () => {
    const handler = vi.fn()
    function Inner({ children }: { children: ReactNode }) {
      return (
        // biome-ignore lint/a11y/noStaticElementInteractions: test harness that prevents Escape like a Form would
        <div
          onKeyDown={(event) => {
            if (event.key === "Escape") event.preventDefault()
          }}
        >
          {children}
        </div>
      )
    }
    const { unmount } = render(
      <OverlayProvider>
        <Escapable onEscape={handler} />
        <Inner>
          <input aria-label="field" />
        </Inner>
      </OverlayProvider>
    )
    screen.getByLabelText("field").focus()
    pressEscape()
    expect(handler).not.toHaveBeenCalled()

    screen.getByLabelText("field").blur()
    pressEscape("Enter")
    expect(handler).not.toHaveBeenCalled()
    unmount()

    render(
      <OverlayProvider>
        <span>empty</span>
      </OverlayProvider>
    )
    const event = pressEscape()
    expect(event.defaultPrevented).toBe(false)
  })

  it("unregisters unmounted layers and removes the listener with the provider", () => {
    const outer = vi.fn()
    const inner = vi.fn()
    const view = (withInner: boolean) => (
      <OverlayProvider>
        <OverlayLayer kind="window" onEscape={outer}>
          {withInner && (
            <OverlayLayer kind="modal" onEscape={inner}>
              <span>modal</span>
            </OverlayLayer>
          )}
        </OverlayLayer>
      </OverlayProvider>
    )
    const { rerender, unmount } = render(view(true))
    pressEscape()
    expect(inner).toHaveBeenCalledTimes(1)

    rerender(view(false))
    pressEscape()
    expect(outer).toHaveBeenCalledTimes(1)

    unmount()
    const event = pressEscape()
    expect(outer).toHaveBeenCalledTimes(1)
    expect(event.defaultPrevented).toBe(false)
  })

  it("is a no-op without a provider", () => {
    const handler = vi.fn()
    render(
      <OverlayLayer kind="modal" onEscape={handler}>
        <Escapable onEscape={handler} />
      </OverlayLayer>
    )
    const event = pressEscape()
    expect(handler).not.toHaveBeenCalled()
    expect(event.defaultPrevented).toBe(false)
  })

  it("passes a nested provider through", () => {
    const handler = vi.fn()
    render(
      <OverlayProvider>
        <OverlayProvider>
          <Escapable onEscape={handler} />
        </OverlayProvider>
      </OverlayProvider>
    )
    expect(document.querySelectorAll('[data-overlay-portal="root"]')).toHaveLength(1)
    pressEscape()
    expect(handler).toHaveBeenCalledTimes(1)
  })
})
