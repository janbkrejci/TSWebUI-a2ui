import { Popper } from "radix-ui/internal"
import * as React from "react"
import { createPortal } from "react-dom"
import { cn } from "../lib/cn"
import { usePortalContainer } from "./portal-container"

/**
 * A tip the component shows and hides itself, placed beside `anchor` (an element or a point) in the
 * portal layer, so no container clips it. It takes no pointer, no focus and no Escape.
 */
export function FloatingTip({
  anchor,
  className,
  ...props
}: Omit<React.ComponentProps<typeof Popper.Content>, "ref"> & {
  anchor: React.RefObject<{ getBoundingClientRect(): DOMRect } | null>
}) {
  const container = usePortalContainer()
  return (
    <Popper.Root>
      <Popper.Anchor virtualRef={anchor} />
      {createPortal(
        <Popper.Content
          collisionPadding={8}
          updatePositionStrategy="always"
          className={cn(
            "pointer-events-none z-popover rounded-md border bg-popover text-popover-foreground text-xs shadow-md",
            className
          )}
          {...props}
        />,
        container ?? document.body
      )}
    </Popper.Root>
  )
}
