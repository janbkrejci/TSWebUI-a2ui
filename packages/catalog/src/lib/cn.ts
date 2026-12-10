import { type ClassValue, clsx } from "clsx"
import { extendTailwindMerge } from "tailwind-merge"

/** The utilities of the theme in styles/globals.css that tailwind-merge does not know. */
const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      "font-weight": ["heading", "label"],
      spacing: ["control", "control-xs", "control-compact", "control-sm", "control-lg"],
    },
  },
})

/** Merge class names; later Tailwind utilities win over conflicting earlier ones (shadcn `cn`). */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs))
}
