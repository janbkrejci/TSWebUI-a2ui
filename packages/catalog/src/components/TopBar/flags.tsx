import { type ReactNode, useId } from "react"

// The national flag colours are fixed artwork, not UI tones, so they are kept as SVG fill values
// (catalog.md X9 covers UI tones only).

type FlagProps = { readonly className?: string }

/** Czech flag (ported from TS `locale-toggle`), decorative. */
export function FlagCZ({ className }: FlagProps): ReactNode {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 900 600"
      className={className}
      aria-hidden="true"
      focusable="false"
      data-flag="cs"
    >
      <rect width="900" height="600" fill="#fff" />
      <rect width="900" height="300" y="300" fill="#d7141a" />
      <polygon points="0,0 450,300 0,600" fill="#11457e" />
    </svg>
  )
}

/**
 * British flag (ported from TS `locale-toggle`), decorative. The clipPath ids come from `useId`,
 * so two flags on one page do not collide (TS used the global ids `s` and `t`).
 */
export function FlagGB({ className }: FlagProps): ReactNode {
  // useId may contain characters such as ":" or "«", which are awkward in url(#...) references.
  const id = `flag-gb-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`
  const outer = `${id}-s`
  const diagonal = `${id}-t`
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 60 30"
      className={className}
      aria-hidden="true"
      focusable="false"
      data-flag="en"
    >
      <clipPath id={outer}>
        <path d="M0,0 v30 h60 v-30 z" />
      </clipPath>
      <clipPath id={diagonal}>
        <path d="M30,15 h30 v15 z v15 h-30 z h-30 v-15 z v-15 h30 z" />
      </clipPath>
      <g clipPath={`url(#${outer})`}>
        <path d="M0,0 v30 h60 v-30 z" fill="#012169" />
        <path d="M0,0 L60,30 M60,0 L0,30" stroke="#fff" strokeWidth="6" />
        <path
          d="M0,0 L60,30 M60,0 L0,30"
          stroke="#C8102E"
          strokeWidth="4"
          clipPath={`url(#${diagonal})`}
        />
        <path d="M30,0 v30 M0,15 h60" stroke="#fff" strokeWidth="10" />
        <path d="M30,0 v30 M0,15 h60" stroke="#C8102E" strokeWidth="6" />
      </g>
    </svg>
  )
}
