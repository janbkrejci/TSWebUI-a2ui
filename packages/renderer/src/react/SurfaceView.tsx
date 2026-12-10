/**
 * Renders one surface from its `root` component (architecture.md §3.1); nothing until `root`
 * exists. Requires a `RendererProvider` above it.
 */
import { ROOT_COMPONENT_ID } from "@tswebui/protocol/integrity"
import type { ReactNode } from "react"
import type { Surface } from "../core/surface"
import { ComponentNode } from "./ComponentNode"
import { SurfaceContext, useComponentEntry } from "./hooks"

export interface SurfaceViewProps {
  readonly surface: Surface
}

export function SurfaceView({ surface }: SurfaceViewProps): ReactNode {
  const root = useComponentEntry(surface, ROOT_COMPONENT_ID)
  if (root === undefined) return null
  return (
    <SurfaceContext value={surface}>
      <ComponentNode id={ROOT_COMPONENT_ID} scope="" />
    </SurfaceContext>
  )
}
