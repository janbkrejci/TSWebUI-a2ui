/**
 * The client time zone (TZ8), next to the locale store.
 *
 *  - The server owns it: the shell TopBar's bound `timeZone` (or the `setTimeZone` function)
 *    sets it. It is not persisted; until it is set, the browser's own zone applies.
 *  - An invalid zone (not an IANA name, TZ2) is ignored with one warning per value.
 *  - Date-time display and entry (DateTimeInput, Table datetime cells, Calendar today) read it.
 */

import { browserTimeZone, isTimeZone } from "@tswebui/schemas/runtime/zoned"
import { useSyncExternalStore } from "react"

export interface TimeZoneStore {
  /** The zone set, else the browser's zone. */
  getTimeZone(): string
  /** Ignores an invalid zone (one warning per value). No notify when unchanged. */
  setTimeZone(zone: string): void
  subscribe(cb: () => void): () => void
}

export interface TimeZoneEnv {
  /** The browser's zone (defaults to `browserTimeZone()`, read at every get while unset). */
  browserZone?: () => string
  warn?: (message: string) => void
}

export function createTimeZoneStore(env: TimeZoneEnv = {}): TimeZoneStore {
  const browserZone = env.browserZone ?? browserTimeZone
  const warn = env.warn ?? ((message: string) => console.warn(message))
  const subs = new Set<() => void>()
  const warned = new Set<string>()
  let zone: string | null = null

  return {
    getTimeZone: () => zone ?? browserZone(),
    setTimeZone(next) {
      // Runtime guard: the value comes from the server (a bound prop or a function call).
      if (!isTimeZone(next)) {
        const key = String(next)
        if (!warned.has(key)) {
          warned.add(key)
          warn(`[a2ui] time zone "${key}" is not a valid IANA time zone; it is ignored`)
        }
        return
      }
      if (next === (zone ?? browserZone())) {
        zone = next
        return
      }
      zone = next
      for (const cb of subs) cb()
    },
    subscribe(cb) {
      subs.add(cb)
      return () => {
        subs.delete(cb)
      }
    },
  }
}

const store = createTimeZoneStore()

/** The client's effective time zone (IANA). */
export const getTimeZone = (): string => store.getTimeZone()
/** Sets the client time zone; an invalid zone is ignored with a warning. */
export const setTimeZone = (zone: string): void => store.setTimeZone(zone)
export const subscribeTimeZone = (cb: () => void): (() => void) => store.subscribe(cb)

export function useTimeZone(): string {
  return useSyncExternalStore(subscribeTimeZone, getTimeZone, getTimeZone)
}
